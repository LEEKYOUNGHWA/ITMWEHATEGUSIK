import { Readable } from 'node:stream'
import { createEngine } from './engine.mjs'

// Evaluate one command on an isolated revision. Publish only after CAS succeeds.
export async function evaluate(state, command, host, storage) {
  const records = state.records ??= {}
  const clients = new Map(), deliveries = new Map()
  const store = {
    records, get: (name,fallback)=>records[name]??fallback, async set(name,value) { records[name] = structuredClone(value) },
    async append(name,value) { (records[name] ??= []).push(structuredClone(value)) },
    async replaceLines(name,rows) { records[name] = structuredClone(rows) }
  }
  function attach(peer) {
    const socket = { readyState: 1, send(raw) {
      const group = deliveries.get(raw) ?? []
      group.push([peer.host,peer.id])
      deliveries.set(raw,group)
    }}
    clients.set(socket,peer)
    return socket
  }
  let socket, peer
  const now = Date.now()
  for (const p of state.peers ?? []) {
    if (p.expires && p.expires <= now) continue
    const conn = attach(p)
    if (p.id === command.id && p.host === host) { socket=conn; peer=p }
  }
  const engine = await createEngine({records,store,clients,requests:state.requests,version:state.version,
    workspace:state.workspace,nearby:storage?.nearby})
  let response
  if (command.http) {
    const {method,url,headers,body,identity}=command.http
    const req = Object.assign(Readable.from(body.length ? [body] : []),{method,url,headers,clientAddress:command.http.address,socket:{remoteAddress:identity}})
    response={statusCode:200,headers:{}}
    await engine.handleRequest(req,{
      setHeader(k,v){response.headers[k]=v},
      set statusCode(n){response.statusCode=n},
      end(data){response.data=data}
    })
  } else if (command.close) {
    if (peer) engine.leave(socket,peer)
  } else if (command.message) {
    if (!peer && command.message.type==='join') {
      if (clients.size >= 64) throw Error('Room full')
      peer = engine.newPeer({headers:{'user-agent':command.agent},socket:{remoteAddress:command.identity}})
      Object.assign(peer,{id:command.id,address:command.address,host,expires:storage?.local?null:now+310000})
      socket=attach(peer)
    }
    if (!peer) throw Error('Rejoin required')
    await engine.handleMessage(socket,peer,JSON.stringify(command.message))
  }
  await engine.drain()
  await engine.connections.queue
  await engine.profiles.queue
  state.version=engine.version()
  state.requests=[...engine.requests].filter(([,at])=>now-at<3600000)
  state.peers=[...clients.values()]
  const packets={}
  for (const [raw,targets] of deliveries) {
    for (const node of new Set(targets.map(t=>t[0]))) {
      (packets[node] ??= []).push([targets.filter(t=>t[0]===node).map(t=>t[1]),JSON.parse(raw)])
    }
  }
  return {state,packets,response,spins:engine.pending()}
}
