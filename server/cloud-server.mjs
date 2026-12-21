import {isIP} from 'node:net'
import http from 'node:http'
import {randomUUID,createHash} from 'node:crypto'
import {WebSocketServer} from 'ws'
import {evaluate} from './cloud-room.mjs'
import {cursorRelay} from './cloud-cursor.mjs'

function clientAddress(req){
  const value=process.env.VERCEL==='1'?String(req.headers['x-vercel-forwarded-for']||'').split(',')[0].trim():req.socket.remoteAddress
  return isIP(value)?value.replace(/^::ffff:/,'').replace(/^::1$/,'127.0.0.1'):''
}
export function cloudServer(db, storage) {
  const host=randomUUID(), sockets=new Map(), timers=new Map()
  const relay=cursorRelay(sockets,async args=>{
    if(!db)return 'ok'
    const {data,error}=await db.rpc('wheel_cursor',args)
    if(error) throw error
    return data
  })
  let subscription, channel, tick, cache, queue=Promise.resolve()
  function listen() {
    if(!db)return Promise.resolve()
    if(subscription) return subscription
    channel=db.channel('wheel:'+host,{config:{private:true}})
    const current=channel
    subscription=new Promise((resolve,reject)=>{
      let connected=false
      const fail=()=>{
        if(channel!==current)return
        subscription=null
        channel=null
        void db.removeChannel(current)
        reject(Error('Realtime unavailable'))
        for(const ws of sockets.values()) ws.close(1012)
      }
      const timeout=setTimeout(fail,18000)
      channel.on('broadcast',{event:'room'},({payload})=>{
        if(payload.points) relay.receive(payload.points)
        if(payload.events) deliver(payload.events,payload.hosts)
      }).subscribe(status=>{
        if(status==='SUBSCRIBED'){connected=true;clearTimeout(timeout);resolve()}
        else if(connected && ['TIMED_OUT','CHANNEL_ERROR','CLOSED'].includes(status)) fail()
      })
    })
    return subscription
  }
  function schedule(spin) {
    if(!spin || timers.has(spin.id)) return
    const delay=Math.max(10,spin.startedAt+spin.duration-Date.now()+20)
    timers.set(spin.id,setTimeout(()=>{
      timers.delete(spin.id)
      if(sockets.size) run({}).catch(()=>{for(const ws of sockets.values())ws.close(1012)})
    },delay))
  }
  function deliver(events=[],hosts=[]) {
    for(const [ids,msg] of events) {
      if(msg.type==='people'||msg.type==='welcome') relay.update(msg.people.length,hosts.filter(h=>h!==host))
      if(msg.type==='spin') schedule(msg.spin)
      for(const id of ids) {
        const ws=sockets.get(id)
        if(ws?.readyState===1) ws.send(JSON.stringify(msg))
      }
    }
  }
  async function transact(command) {
    for(let i=0;i<12;i++) {
      if(storage) {
        cache=await storage.read(cache)
      } else if(cache) {
        const check=await db.from('wheel_room').select('revision').eq('id',1).single()
        if(check.error) throw check.error
        if(check.data.revision!==cache.revision) cache=null
      }
      if(!cache) {
        const fetched=await db.from('wheel_room').select('revision,state').eq('id',1).single()
        if(fetched.error) throw fetched.error
        cache=fetched.data
      }
      const data=structuredClone(cache)
      const before=JSON.stringify(data.state)
      const {state,packets,response,spins}=await evaluate(data.state,command,host,storage)
      const local=packets[host]
      delete packets[host]
      const hosts=[...new Set(state.peers.map(p=>p.host))]
      for(const key in packets) packets[key]={events:packets[key],hosts}
      if(Object.keys(packets).length || before!==JSON.stringify(state)) {
        const result=storage ? await storage.commit(cache,state,packets) :
          await db.rpc('wheel_commit',{expected:data.revision,updated:state,packets})
        if(result.error) throw result.error
        if(!result.data) {cache=null;await new Promise(r=>setTimeout(r,20+Math.random()*80));continue}
        cache={revision:data.revision+1,state}
      }
      deliver(local,hosts)
      relay.update(state.peers.length,hosts.filter(h=>h!==host))
      spins.forEach(schedule)
      return response
    }
    throw Error('Room busy')
  }
  function run(command) {
    const pending=queue.then(()=>transact(command))
    queue=pending.catch(e=>console.error('Room request failed',e.code||e.name))
    return pending
  }
  function identity(req,res) {
    let token=req.headers.cookie?.match(/(?:^|; *)wheel_device=([a-f0-9-]{36})(?:;|$)/)?.[1]
    if(!token && res) {
      token=randomUUID()
      res.setHeader('Set-Cookie','wheel_device='+token+'; HttpOnly; '+(db?'Secure; ':'')+'SameSite=Lax; Path=/; Max-Age=31536000')
    }
    return token && createHash('sha256').update(token).digest('hex')
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','private, no-store')
    try {
      const url=new URL(req.url,'https://localhost')
      const route=url.searchParams.get('wheelRoute')
      if(route) { url.pathname='/api/'+route;url.searchParams.delete('wheelRoute') }
      const key=identity(req,res)
      if(url.pathname==='/api/session') {res.statusCode=204;return res.end()}
      if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host) {res.statusCode=403;return res.end()}
      const chunks=[]
      let length=0
      for await(const chunk of req) {
        if((length+=chunk.length)>8192){res.statusCode=413;return res.end()}
        chunks.push(chunk)
      }
      const reply=await run({http:{method:req.method,url:url.pathname+url.search,headers:req.headers,body:Buffer.concat(chunks),identity:key,address:clientAddress(req)}})
      res.writeHead(reply.statusCode,reply.headers)
      res.end(reply.data)
    } catch {res.statusCode=503;res.end('Room unavailable')}
  })
  const wss=new WebSocketServer({noServer:true,maxPayload:16384})
  server.on('upgrade',(req,socket,head)=>{
    try {
      const key=identity(req)
      if(!key || new URL(req.headers.origin).host!==req.headers.host) return socket.destroy()
      wss.handleUpgrade(req,socket,head,ws=>{
        const id=randomUUID()
        sockets.set(id,ws)
        const end=db?setTimeout(()=>ws.close(1012),275000):null
        let joined=false, count=0, start=0
        const ready=listen()
        ready.catch(()=>ws.close(1012))
        function loop(){
          if(!sockets.size){tick=null;return}
          relay.flush().catch(()=>{})
          tick=setTimeout(loop,relay.interval())
        }
        if(!tick) loop()
        ws.on('error',()=>ws.terminate())
        ws.on('message',async raw=>{
          try {
            const now=Date.now(), message=JSON.parse(raw.toString())
            if(now-start>1000){start=now;count=0}
            if(message.type==='cursor'){if(joined)relay.cursor(id,message);return}
            if(++count>24) return
            if(message.type==='ping') return ws.send(JSON.stringify({type:'clock',serverNow:now,sentAt:message.sentAt}))
            if(!joined && message.type!=='join')return
            await ready
            if(ws.readyState!==1)return
            joined=true
            await run({id,identity:key,address:clientAddress(req),agent:req.headers['user-agent'],message})
          } catch {ws.close(1012)}
        })
        ws.on('close',()=>{
          clearTimeout(end); sockets.delete(id)
          if(joined) run({id,close:true}).catch(()=>{})
        })
      })
    } catch {socket.destroy()}
  })
  return server
}
