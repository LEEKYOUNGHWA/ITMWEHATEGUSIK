import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {cloudServer} from '../server/cloud-server.mjs'

test('two cloud nodes exchange chat and cursors without saving cursor movements', {timeout:10000}, async t=>{
  let record={revision:0,state:{}}
  const channels=new Map()
  const db={
    channel(name){
      return {on(_,__,handler){channels.set(name,handler);return this},subscribe(cb){cb('SUBSCRIBED')}}
    },
    from(){return {select(){return this},eq(){return this},single(){return {data:structuredClone(record)}}}},
    rpc(name,args) {
      if(name==='wheel_cursor'){
        for(const n of args.nodes)channels.get('wheel:'+n)({payload:{points:args.points}})
        return {data:'ok'}
      }
      if(record.revision!==args.expected) return {data:false}
      record={revision:record.revision+1,state:structuredClone(args.updated)}
      for(const [n,payload] of Object.entries(args.packets))channels.get('wheel:'+n)({payload})
      return {data:true}
    }
  }
  async function connect(name){
    const server=cloudServer(db,{
      read:()=>structuredClone(record),
      commit:(previous,updated,packets)=>db.rpc('commit',{expected:previous.revision,updated,packets})
    })
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
    const host='127.0.0.1:'+server.address().port
    const res=await fetch('http://'+host+'/api/session')
    assert.equal(res.status,204)
    const cookie=res.headers.get('set-cookie').split(';')[0]
    const ws=new WebSocket('ws://'+host+'/api/ws',{origin:'http://'+host,headers:{cookie}})
    t.after(()=>{ws.terminate();server.close()})
    const wait=type=>new Promise(resolve=>{
      function receive(raw){const m=JSON.parse(raw);if(m.type===type){ws.off('message',receive);resolve(m)}}
      ws.on('message',receive)
    })
    await once(ws,'open')
    const send=m=>ws.send(JSON.stringify(m))
    send({type:'join',name})
    await wait('welcome')
    const account=await fetch('http://'+host+'/api/ws?wheelRoute=me',{headers:{cookie}})
    assert.equal(account.status,200)
    return {wait,send}
  }
  const a=await connect('A'), b=await connect('B')
  b.send({type:'chat',requestId:'msg',text:'hello'})
  assert.equal((await a.wait('chat')).chat.text,'hello')
  const before=record.revision
  a.send({type:'cursor',visible:true,x:.5,y:.1})
  assert.deepEqual((await b.wait('cursor')).cursor,{x:.5,y:.1})
  assert.equal(record.revision,before)
})
