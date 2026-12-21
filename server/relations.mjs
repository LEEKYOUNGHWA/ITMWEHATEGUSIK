import { isDeepStrictEqual as equal } from 'node:util'
import { ROOM_IDS, roomInfo } from '../shared/rooms.mjs'

// Translate the engine's domain objects to independently writable rows.
// Keep extension fields (including historical snapshots) on their owning row.
export function split(state) {
  const f=state.files||{}
  const catalog=f['restaurants.json']||[]
  const {items=[],...christmas_meta}=f['christmas.json']||{}
  const result={
    meta:{catalog_version:state.version??0,peers:state.peers||[],requests:state.requests||[],christmas_meta},
    users:Object.entries(f['profiles.json']||{}).map(([device_key,{id,name,emoji,theme,...extra}])=>
      ({id,device_key,name,emoji,theme:theme??null,extra})),
    connections:Object.entries(f['connections.json']||{}).flatMap(([profile_id,rows])=>
      rows.map(({id,connectedAt,browser,os,...extra},sort_order)=>({id,profile_id,connected_at:connectedAt,browser,os,sort_order,extra}))),
    rooms:[],room_state:[],room_restaurants:[],
    restaurants:catalog.map(({id,name,category,address,lat,lng,sourceId,room,excluded,...extra},sort_order)=>
      ({id,name,category,address,lat,lng,source_id:sourceId??null,sort_order,extra})),
    chat_messages:(f['chat.jsonl']||[]).map(({id,profileId,text,at,...extra},sort_order)=>
      ({id,profile_id:profileId,text,at_ms:at,sort_order,extra})),
    spin_history:(f['history.jsonl']||[]).map(({id,room,restaurantId,at,actor,restaurant,...extra},sort_order)=>
      ({id,room_id:room,restaurant_id:restaurantId,at_ms:at,actor,restaurant,sort_order,extra})),
    christmas_items:items.map(({id,tool,...extra},sort_order)=>({id,tool,sort_order,extra}))
  }
  for(const id of ROOM_IDS){
    const {radiusKm=1,randomMode=roomInfo(id).defaultMode||'visible',selectedIds,angle=0,
      activeSpin=null,completedWheel=null,...extra}=f['settings.json']?.rooms?.[id]||{}
    result.rooms.push({id,radius_km:radiusKm,random_mode:randomMode,extra})
    result.room_state.push({id,angle,active_spin:activeSpin,completed_wheel:completedWheel})
    for(const place of catalog.filter(p=>p.room===id)){
      const order=selectedIds?selectedIds.indexOf(place.id):result.room_restaurants.length
      result.room_restaurants.push({id:id+':'+place.id,room_id:id,restaurant_id:place.id,
        excluded:!!place.excluded,selected:order>=0,selection_order:order>=0?order:null})
    }
  }
  return result
}

const ordered=list=>[...list].sort((a,b)=>a.sort_order-b.sort_order)
export function combine(rows){
  const {meta}=rows
  const links=new Map(rows.room_restaurants.map(r=>[r.restaurant_id,r]))
  const rooms={}
  for(const {id,radius_km,random_mode,extra} of rows.rooms) {
    const wheel=rows.room_state.find(r=>r.id===id)
    const selectedIds=rows.room_restaurants.filter(l=>l.room_id===id&&l.selected)
      .sort((a,b)=>a.selection_order-b.selection_order).map(l=>l.restaurant_id)
    rooms[id]={...extra,radiusKm:radius_km,randomMode:random_mode,selectedIds,angle:wheel.angle,
      activeSpin:wheel.active_spin,completedWheel:wheel.completed_wheel}
  }
  const connections={}
  for(const {profile_id,id,connected_at,browser,os,extra} of ordered(rows.connections)){
    (connections[profile_id]??=[]).push({...extra,id,connectedAt:connected_at,browser,os})
  }
  return {version:meta.catalog_version,peers:meta.peers,requests:meta.requests,files:{
    'settings.json':{rooms},
    'profiles.json':Object.fromEntries(rows.users.map(({device_key,id,name,emoji,theme,extra})=>
      [device_key,{...extra,id,name,emoji,...(theme==null?{}:{theme})}])),
    'connections.json':connections,
    'restaurants.json':ordered(rows.restaurants).map(({id,name,category,address,lat,lng,source_id,extra})=>{
      const link=links.get(id)
      return {...extra,id,name,category,address,lat,lng,room:link.room_id,excluded:link.excluded,
        ...(source_id==null?{}:{sourceId:source_id})}
    }),
    'history.jsonl':ordered(rows.spin_history).map(({id,room_id,restaurant_id,at_ms,actor,restaurant,extra})=>
      ({...extra,id,room:room_id,restaurantId:restaurant_id,at:at_ms,actor,restaurant})),
    'chat.jsonl':ordered(rows.chat_messages).map(({id,profile_id,text,at_ms,extra})=>
      ({...extra,id,profileId:profile_id,text,at:at_ms})),
    'christmas.json':{...meta.christmas_meta,items:ordered(rows.christmas_items).map(({id,tool,extra})=>({...extra,id,tool}))}
  }}
}

export function delta(previous,next){
  const before=previous?split(previous):{}, after=split(next)
  const changes={meta:{}}
  for(const [key,val] of Object.entries(after.meta)){
    if(!equal(before.meta?.[key],val)) changes.meta[key]=val
  }
  for(const [table,rows] of Object.entries(after)){
    if(table==='meta')continue
    const old=new Map((before[table]||[]).map(row=>[row.id,row]))
    const put=rows.filter(row=>{
      const changed=!equal(old.get(row.id),row)
      old.delete(row.id)
      return changed
    })
    if(put.length||old.size)changes[table]={put,remove:[...old.keys()]}
  }
  return changes
}
