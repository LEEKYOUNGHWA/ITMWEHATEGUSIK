import {snackNames,snackName} from '../server/snack-names.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {workspaceServer,validSlug} from '../server/workspaces.mjs'
import {memorySpaces} from './memory-spaces.mjs'
import {split,combine,delta} from '../server/relations.mjs'
import {PLACES} from './places.mjs'

test('rooms have safe URLs, scoped sessions and isolated shared locations', {timeout:15000}, async t=>{
  for(const name of ['api','../abc','a b','profile','A',''])assert.equal(validSlug(name),false)
  const source=async center=>({metadata:{count:3},places:[0,1,2].map(i=>({
    id:'source_'+i,sourceId:String(i),room:'dinner',rooms:['dinner'],name:center.name+i,lat:center.lat,lng:center.lng
  }))})
  const spaces=await memorySpaces(source)
  const server=workspaceServer(spaces)
  const clients=[]
  t.after(async()=>{
    await Promise.all(clients.map(async ws=>{
      if(ws.readyState===WebSocket.CLOSED)return
      const done=once(ws,'close')
      ws.close()
      await done
    }))
    // Health reads are queued after the corresponding socket close writes.
    for(const slug of ['gangseo','team']){
      const result=await fetch(origin+'/api/health',{headers:{'X-Wheel-Space':slug}})
      assert.equal((await result.json()).online,0)
    }
    server.closeAllConnections()
    server.close()
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const create=(location,slug='team')=>fetch(origin+'/api/workspaces',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({slug,name:'Team',location})})
  const marker={name:'지도 선택',lat:37.578584,lng:126.992569}
  assert.equal((await create({...marker,lat:92},'invalid')).status,400)
  assert.equal((await create(undefined,'invalid')).status,400)
  assert.equal((await create(marker,'itm')).status,400)
  assert.equal((await create(marker,'map-pin')).status,201)
  assert.equal((await create(PLACES[1],'anguk')).status,201)
  assert.equal((await create(PLACES[0])).status,201)
  assert.equal((await create(PLACES[0])).status,409)
  const read=async slug=>(await fetch(origin+'/api/state',{headers:{'X-Wheel-Space':slug}})).json()
  const listed=await (await fetch(origin+'/api/workspaces')).json()
  assert.ok(listed.some(r=>r.slug==='gangseo'&&r.name==='강서타워'))
  assert.ok(!listed.some(r=>r.slug==='itm'))
  assert.deepEqual(listed.find(r=>r.slug==='map-pin'),{slug:'map-pin',name:'Team',location:marker.name,lat:marker.lat,lng:marker.lng})
  assert.equal((await create(marker,'gangseo')).status,409)
  assert.deepEqual((await read('gangseo')).workspace.location,PLACES[0])
  assert.equal((await fetch(origin+'/api/state',{headers:{'X-Wheel-Space':'itm'}})).status,404)
  const pinned=await read('map-pin')
  assert.deepEqual(pinned.workspace.location,marker)
  assert.deepEqual(pinned.workspace.locations,[marker])
  assert.equal(pinned.rooms.dinner.poolSize,3)
  assert.deepEqual((await read('anguk')).workspace.location,PLACES[1])
  const pinnedStore=await spaces.open('map-pin')
  assert.deepEqual((await pinnedStore.read()).state.workspace.location,marker)
  async function join(slug,name,cookie){
    const r=await fetch(origin+'/api/session')
    const ws=new WebSocket(origin.replace('http','ws')+'/api/ws?space='+slug,{origin,headers:{'x-vercel-forwarded-for':'192.0.2.10',cookie:cookie || r.headers.get('set-cookie').split(';')[0]}})
    clients.push(ws)
    const send=m=>ws.send(JSON.stringify(m))
    const wait=type=>new Promise(resolve=>{
      function receive(raw){const m=JSON.parse(raw);if(m.type===type){ws.off('message',receive);resolve(m)}}
      ws.on('message',receive)
    })
    await once(ws,'open')
    send({type:'join',name})
    const hello=await wait('welcome')
    return {wait,send,hello,ws,cookie:cookie || r.headers.get('set-cookie').split(';')[0]}
  }
  const a=await join('gangseo','A'),b=await join('gangseo','B'),c=await join('team','C')
  assert.equal(c.hello.people.length,1)
  const secondTab=await join('team','ignored',c.cookie)
  assert.equal(secondTab.hello.people.length,1)
  assert.equal(secondTab.hello.self.profileId,c.hello.self.profileId)
  assert.equal(secondTab.hello.people[0].id,c.hello.self.profileId)
  secondTab.ws.close()
  await once(secondTab.ws,'close')
  const legacy=await join('wonseo','친구 40')
  assert.ok(snackNames.includes(legacy.hello.self.name))
  const fresh=await join('wonseo',legacy.hello.self.name)
  assert.notEqual(fresh.hello.self.name,legacy.hello.self.name)
  legacy.send({type:'profile',name:'내가고른이름'})
  assert.equal((await legacy.wait('welcome')).self.name,'내가고른이름')
  const again=await join('wonseo','친구 40',legacy.cookie)
  assert.equal(again.hello.self.name,'내가고른이름')
  const expectedIp=process.env.VERCEL==='1'?'192.0.2.10':'127.0.0.1'
  assert.deepEqual(b.hello.people.map(p=>p.address),[expectedIp,expectedIp])
  assert.equal(new Set(b.hello.people.map(p=>p.id)).size,2)
  assert.equal((await (await fetch(origin+'/api/health',{headers:{'X-Wheel-Space':'gangseo'}})).json()).online,2)
  assert.notEqual(a.hello.self.profileId,b.hello.self.profileId)
  a.send({type:'location',location:PLACES[1]})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  assert.deepEqual((await read('gangseo')).workspace.location,PLACES[0])
  assert.deepEqual((await read('wonseo')).workspace.location,PLACES[1])
  assert.equal((await read('team')).workspace.location.name,'강서타워')
  a.send({type:'chat',requestId:'test',text:'test'})
  await b.wait('chat')
  assert.equal((await read('team')).chats.length,0)
  b.send({type:'spin',requestId:'spin',room:'dinner'})
  const start=await a.wait('spin')
  assert.equal(start.spin.location,'강서타워')
  a.send({type:'location',location:PLACES[0]})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  const done=await b.wait('result')
  assert.equal(done.result.location,'강서타워')
  a.send({type:'location',location:{name:'서울',lat:37.57,lng:126.99}})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  assert.equal((await read('gangseo')).history.length,1)
  assert.equal((await read('team')).history.length,0)
  const restored=await spaces.open('gangseo')
  const current=(await restored.read()).state
  assert.equal(current.workspace.location.name,'강서타워')
  assert.equal(current.records['history'][0].id,done.result.id)
  assert.equal(current.records['chat'][0].text,'test')
  assert.equal(Object.keys(current.records['profiles']).length,2)
  assert.deepEqual(combine(split(current)).records,current.records)
  const changed=structuredClone(current)
  changed.records['chat'][0].text='new'
  assert.deepEqual(Object.keys(delta(current,changed)),['meta','chat_messages'])
})

test('100 snack nicknames are distinct and skip previously assigned names',()=>{
  const used=new Set()
  assert.equal(new Set(snackNames).size,100)
  for(let i=0;i<100;i++) {
    const name=snackName(used)
    assert.ok(snackNames.includes(name))
    assert.ok(!used.has(name))
    used.add(name)
  }
  assert.ok(!used.has(snackName(used)))
})
