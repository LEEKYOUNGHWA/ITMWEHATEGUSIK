import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {once} from 'node:events'
import {WebSocket} from 'ws'
import {workspaceServer,validSlug} from '../server/workspaces.mjs'
import {localSpaces} from '../server/local-spaces.mjs'
import {split,combine,delta} from '../server/relations.mjs'
import {LOCATIONS} from '../shared/places.mjs'
import {invitationText} from '../shared/christmas.mjs'

test('rooms have safe URLs, scoped invitations and isolated shared locations', {timeout:15000}, async t=>{
  for(const name of ['api','../abc','a b','profile','A',''])assert.equal(validSlug(name),false)
  assert.ok(invitationText('hi','https://example.org','/team').includes('https://example.org/team/tree'))
  const dir=await mkdtemp(path.join(tmpdir(),'itm-workspace-'))
  const source=async center=>({metadata:{count:3},places:[0,1,2].map(i=>({
    id:'source_'+i,sourceId:String(i),room:'dinner',rooms:['dinner'],name:center.name+i,lat:center.lat,lng:center.lng
  }))})
  const server=workspaceServer(await localSpaces(dir,source))
  const clients=[]
  t.after(async()=>{
    await Promise.all(clients.map(async ws=>{
      if(ws.readyState===WebSocket.CLOSED)return
      const done=once(ws,'close')
      ws.close()
      await done
    }))
    // Health reads are queued after the corresponding socket close writes.
    for(const slug of ['itm','team']){
      const result=await fetch(origin+'/api/health',{headers:{'X-Wheel-Space':slug}})
      assert.equal((await result.json()).online,0)
    }
    server.closeAllConnections()
    server.close()
    await rm(dir,{recursive:true,force:true,maxRetries:5,retryDelay:100})
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const origin='http://127.0.0.1:'+server.address().port
  const create=(location,slug='team')=>fetch(origin+'/api/workspaces',{method:'POST',headers:{origin,'Content-Type':'application/json'},body:JSON.stringify({slug,name:'Team',location})})
  const marker={name:'지도 선택',lat:37.578584,lng:126.992569}
  assert.equal((await create({...marker,lat:92},'invalid')).status,400)
  assert.equal((await create({...marker,name:'강서타워'},'invalid')).status,400)
  assert.equal((await create(marker,'map-pin')).status,201)
  assert.equal((await create(LOCATIONS[1],'anguk')).status,201)
  assert.equal((await create()).status,201)
  assert.equal((await create()).status,409)
  const read=async slug=>(await fetch(origin+'/api/state',{headers:{'X-Wheel-Space':slug}})).json()
  const listed=await (await fetch(origin+'/api/workspaces')).json()
  assert.ok(listed.some(r=>r.slug==='gangseo'&&r.name==='강서타워'))
  assert.ok(!listed.some(r=>r.slug==='itm'))
  assert.equal((await create(marker,'gangseo')).status,409)
  assert.deepEqual((await read('gangseo')).workspace,(await read('itm')).workspace)
  const pinned=await read('map-pin')
  assert.deepEqual(pinned.workspace.location,marker)
  assert.deepEqual(pinned.workspace.locations,[marker])
  assert.equal(pinned.rooms.dinner.poolSize,3)
  assert.deepEqual((await read('anguk')).workspace.location,LOCATIONS[1])
  const pinnedStore=await (await localSpaces(dir,source)).open('map-pin')
  assert.deepEqual((await pinnedStore.read()).state.workspace.location,marker)
  async function join(slug,name){
    const r=await fetch(origin+'/api/session')
    const ws=new WebSocket(origin.replace('http','ws')+'/api/ws?space='+slug,{origin,headers:{cookie:r.headers.get('set-cookie').split(';')[0]}})
    clients.push(ws)
    const send=m=>ws.send(JSON.stringify(m))
    const wait=type=>new Promise(resolve=>{
      function receive(raw){const m=JSON.parse(raw);if(m.type===type){ws.off('message',receive);resolve(m)}}
      ws.on('message',receive)
    })
    await once(ws,'open')
    send({type:'join',name})
    const hello=await wait('welcome')
    return {wait,send,hello}
  }
  const a=await join('itm','A'),b=await join('gangseo','B'),c=await join('team','C')
  assert.equal(c.hello.people.length,1)
  assert.equal(b.hello.people[0].address,'127.0.0.1')
  assert.notEqual(a.hello.self.profileId,b.hello.self.profileId)
  a.send({type:'location',location:LOCATIONS[1]})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  assert.deepEqual((await read('itm')).workspace.location,LOCATIONS[0])
  assert.deepEqual((await read('wonseo')).workspace.location,LOCATIONS[1])
  assert.equal((await read('team')).workspace.location.name,'강서타워')
  a.send({type:'chat',requestId:'test',text:'test'})
  await b.wait('chat')
  assert.equal((await read('team')).chats.length,0)
  b.send({type:'spin',requestId:'spin',room:'dinner'})
  const start=await a.wait('spin')
  assert.equal(start.spin.location,'강서타워')
  a.send({type:'location',location:LOCATIONS[0]})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  const done=await b.wait('result')
  assert.equal(done.result.location,'강서타워')
  a.send({type:'location',location:{name:'서울',lat:37.57,lng:126.99}})
  assert.match((await a.wait('error')).message,/변경할 수 없어요/)
  assert.equal((await read('itm')).history.length,1)
  assert.equal((await read('team')).history.length,0)
  const restored=await (await localSpaces(dir,source)).open('itm')
  const current=(await restored.read()).state
  assert.equal(current.workspace.location.name,'강서타워')
  assert.equal(current.files['history.jsonl'][0].id,done.result.id)
  assert.equal(current.files['chat.jsonl'][0].text,'test')
  assert.equal(Object.keys(current.files['profiles.json']).length,2)
  assert.deepEqual(combine(split(current)).files,current.files)
  const changed=structuredClone(current)
  changed.files['chat.jsonl'][0].text='new'
  assert.deepEqual(Object.keys(delta(current,changed)),['meta','chat_messages'])
})
