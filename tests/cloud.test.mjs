import test from 'node:test'
import assert from 'node:assert/strict'
import {loadRestaurants} from '../server/model.mjs'
import {evaluate} from '../server/cloud-room.mjs'
import {PLACES} from './places.mjs'
import {cursorRelay} from '../server/cloud-cursor.mjs'

test('cloud room shares results, preserves chat and isolates browsers across instances',async()=>{
  const storage={nearby:async()=>({metadata:null,places:[]})}
  let current={workspace:{slug:'gangseo',name:'강서타워',location:PLACES[0],locations:[]},records:{'restaurants':await loadRestaurants('config/restaurants.json')}}
  async function run(id,message) {
    const host=id+'-host'
    const result=await evaluate(structuredClone(current),{id,identity:id,message},host,storage)
    current=result.state
    return result.packets
  }
  const a=await run('a',{type:'join',name:'A'})
  const b=await run('b',{type:'join',name:'B'})
  assert.equal(b['a-host'][0][1].people.length,2)
  assert.notEqual(a['a-host'][0][1].self.profileId,b['b-host'][0][1].self.profileId)
  await run('a',{type:'chat',text:'hello',requestId:'one'})
  assert.equal(current.records['chat'].length,1)
  const response=await evaluate(structuredClone(current),{http:{identity:'a',url:'/api/me',headers:{},method:'GET',body:Buffer.alloc(0)}},'other',storage)
  assert.equal(response.response.statusCode,200)
  const spin=(await run('b',{type:'spin',room:'lunch',requestId:'s'}))['a-host'][0][1].spin
  assert.ok(spin.winnerId)
  const again=await run('a',{type:'spin',room:'lunch',requestId:'s2'})
  assert.equal(again['a-host'][0][1].type,'error')
  current.records['settings'].rooms.lunch.activeSpin.startedAt-=10000
  const end=await evaluate(current,{},'other',storage)
  assert.equal(end.packets['b-host'][0][1].result.id,spin.id)
  await evaluate(end.state,{},'other',storage)
  assert.equal(end.state.records['history'].length,1)
})

test('cursor relay coalesces moves, skips solo sessions, pauses remote traffic on quota and resumes next UTC day',async()=>{
  const sent=[],calls=[]
  const socket={readyState:1,bufferedAmount:0,send:m=>sent.push(JSON.parse(m))}
  const relay=cursorRelay(new Map([['b',socket]]),async args=>{calls.push(args);return args.lease?'ok':'limit'})
  const move=x=>relay.cursor('a',{visible:true,x,y:1})
  relay.update(1,[]);move(.1);await relay.flush(500)
  assert.equal(calls.length,0)
  relay.update(20,['remote'])
  for(let i=0;i<200;i++)move(i/200)
  await relay.flush(2000)
  assert.equal(sent.length,1)
  assert.equal(sent[0].cursor.x,.995)
  assert.equal(calls[1].points.length,1)
  move(.4);await relay.flush(7000)
  assert.equal(calls.length,2)
  assert.equal(sent.length,2)
  await relay.flush(86400000)
  move(.1);await relay.flush(86401000)
  assert.equal(calls.length,4)
})

test('cursor relay stops sending when daily traffic leases are exhausted',async()=>{
  const relay=cursorRelay(new Map([['b',{readyState:1,send:()=>assert.fail()}]]),async()=>'limit')
  relay.update(2,[]);relay.cursor('a',{visible:false});await relay.flush()
})
