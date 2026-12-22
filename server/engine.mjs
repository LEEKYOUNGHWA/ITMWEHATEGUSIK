import { snackName, snackNames } from './snack-names.mjs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { randomUUID, randomInt } from 'node:crypto'
import { WebSocket } from 'ws'
import { readJson, validateRestaurants, createSpin, EMOJIS, TAU, IpProfiles, normalizeIp, ROOM_IDS } from './model.mjs'

import { distanceKm as distanceFrom, eligible as eligibleFrom, validRadius } from '../shared/places.mjs'
import { roomsForPlace, placeRooms, roomNames, roomInfo } from '../shared/rooms.mjs'
import { validateSharing } from '../shared/sharing.mjs'
import { pageRecords } from '../shared/timeline.mjs'
import { ConnectionHistory, describeAgent } from './connections.mjs'
import { handleAccount } from './account-http.mjs'
import { handleChat } from './chat-http.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export async function createEngine(cloud) {
const {store}=cloud
const readData=(name,fallback)=>cloud.records[name]??fallback
const lines=name=>readData(name,[])
let restaurants=validateRestaurants(readData('restaurants',[]))
const workspace=cloud?.workspace
const center=workspace?.location||cloud.center
const distanceKm=p=>distanceFrom(p,center)
const eligible=(p,radius,includeHidden)=>eligibleFrom(p,center,radius,includeHidden)
let sourceIndex = workspace ? await cloud.nearby(workspace.location) : await readData('source-index', { metadata: null, places: [] })
let sourceBusy = false
let sourceLookup = new Map(sourceIndex.places.map(p => [p.sourceId, p]))
const categoryFile = path.join(root, 'config/source-categories.json')
// Re-derive each source place's room from the current category settings, so a new room
// (or a moved code) applies without re-importing the source CSV.
const sourceCategories = await readJson(categoryFile, {})
const classifySource = index => ({ ...index, places: index.places.map(r => { if (!r.categoryCode) return r; const rooms = roomsForPlace(r, sourceCategories); return { ...r, room: rooms[0] || null, rooms } }) })
if(!workspace) sourceIndex = classifySource(sourceIndex)
sourceLookup = new Map(sourceIndex.places.map(p => [p.sourceId, p]))
const saved = await readData('settings', {})
const profiles = new IpProfiles(store, await readData('profiles', {}))
await profiles.persistIds()
const connections=await ConnectionHistory.open(store)
const history = (await lines('history')).map(h => ({ ...h, room: h.room || 'lunch' })).map((row, sequence) => ({...row, sequence}))
const chats = (await lines('chat')).map((row, sequence) => ({...row, sequence}))
const rooms = Object.fromEntries(ROOM_IDS.map(key => {
  const previous = saved.rooms?.[key] || (key === 'lunch' ? saved : {})
  const candidates = restaurants.filter(r => r.room === key)
  return [key, {
    selectedIds: Array.isArray(previous.selectedIds) ? candidates.filter(r => previous.selectedIds.includes(r.id)).map(r => r.id) : candidates.map(r => r.id),
    radiusKm: validRadius(previous.radiusKm) ? previous.radiusKm : 1,
    randomMode: ['all', 'visible'].includes(previous.randomMode) ? previous.randomMode : (roomInfo(key).defaultMode || 'visible'),
    angle: Number.isFinite(previous.angle) ? previous.angle : 0,
    completedWheel: previous.completedWheel || null,
    spin: previous.activeSpin || null,
    lastResult: history.findLast(h => h.room === key) || null
  }]
}))
let catalogVersion = cloud?.version ?? 0, mutationQueue = Promise.resolve()
const clients = cloud?.clients ?? new Map(), requests = new Map(cloud?.requests)
const send = (ws, type, payload) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type, ...payload })) }
const broadcast = (type, payload, except) => { for (const ws of clients.keys()) if (ws !== except) send(ws, type, payload) }
const personId = peer => workspace && peer.profileId || peer.id
const people = () => {
  const online = new Map()
  for (const peer of clients.values()) {
    if (!peer.joined) continue
    const id = personId(peer)
    const {name,emoji,color,cursor,message,messageAt,address} = peer
    online.set(id,{id,name,emoji,color,cursor,message,messageAt,...(workspace?{address}:{})})
  }
  return [...online.values()]
}
const settings = (overrides = {}) => ({ rooms: Object.fromEntries(ROOM_IDS.map(key => [key, { selectedIds: rooms[key].selectedIds, radiusKm: rooms[key].radiusKm, randomMode: rooms[key].randomMode, angle: rooms[key].angle, completedWheel: rooms[key].completedWheel, activeSpin: rooms[key].spin, ...overrides[key] }])) })
// Lunch aliases let already-open clients reconnect during this update.
const withActor = row => row && { ...row, actor: profiles.current(row.actor) }
const catalogView = () => restaurants.map(r => ({ ...r, sourceMissing: !!(r.sourceId && sourceIndex.metadata && !sourceLookup.has(r.sourceId)) }))
function pool(key) {
  const room = rooms[key], all = room.randomMode === 'all', catalog = catalogView()
  const rows = catalog.filter(r => r.room === key && (all || room.selectedIds.includes(r.id)) && eligible(r, room.radiusKm, all))
  // A place registered in another room can still join this room's full random draw.
  if (all) { const registered = new Set(catalog.filter(r => r.room === key).map(r => r.sourceId).filter(Boolean)); rows.push(...sourceIndex.places.filter(r => placeRooms(r).includes(key) && !registered.has(r.sourceId) && eligible(r, room.radiusKm, true))) }
  return rows
}
function sample(rows, count = 12) {
  const result = [...rows]
  for (let i = 0; i < Math.min(count, result.length); i++) { const j = randomInt(i, result.length); [result[i], result[j]] = [result[j], result[i]] }
  return result.slice(0, count)
}
const sourceStatus = () => ({ ...sourceIndex.metadata, busy: sourceBusy, ready: !!sourceIndex.metadata, development: process.env.APP_DEVELOPMENT === '1' })
function roomView(key) {
  const rows=pool(key),preview=rooms[key].randomMode==='all'?rows.slice(0,12):rows
  return {...rooms[key],poolSize:rows.length,effectiveIds:preview.map(r=>r.id),previewRestaurants:preview,spin:withActor(rooms[key].spin),lastResult:withActor(rooms[key].lastResult)}
}
const roomSnapshots = () => Object.fromEntries(ROOM_IDS.map(key => [key, roomView(key)]))
const snapshot = () => ({ workspace, chatUpdates: chats.filter(row => row.revision).map(({id,text,revision,editedAt,deleted,deletedAt}) => ({id,text,revision,editedAt,deleted,deletedAt})), serverNow: Date.now(), restaurants: catalogView(), sourceStatus: sourceStatus(), catalogVersion, rooms: roomSnapshots(), selectedIds: rooms.lunch.selectedIds, angle: rooms.lunch.angle, spin: withActor(rooms.lunch.spin), lastResult: withActor(rooms.lunch.lastResult), history: history.slice(-50).map(withActor), chats: chats.slice(-50).map(c => profiles.current(c)), timeline: { history: { ...pageRecords(history), items: undefined }, chat: { ...pageRecords(chats), items: undefined } }, people: people() })
function publishProfile(ip,identity) {
  for(const peer of clients.values())if(peer.ip===ip&&peer.joined){peer.name=identity.name;peer.emoji=identity.emoji;if(identity.id)peer.profileId=identity.id}
  for(const [peerSocket,peer]of clients)if(peer.ip===ip&&peer.joined)send(peerSocket,'welcome',{self:{id:peer.id,profileId:peer.profileId,name:peer.name,emoji:peer.emoji},...snapshot()})
  broadcast('people',{people:people()});if(identity.id)broadcast('rename',{profileId:identity.id,name:identity.name,emoji:identity.emoji})
}
const error = (ws, message, requestId) => send(ws, 'error', { message, requestId })
const storageError = e => { console.error('파일 저장 실패:', e); broadcast('error', { message: '파일 저장에 실패했습니다. 디스크 공간과 폴더 권한을 확인하세요.' }) }
function mutate(operation) {
  const result = mutationQueue.then(operation)
  mutationQueue = result.catch(() => {})
  return result
}
async function finalizeSpin(key) {
  const state = rooms[key], spin = state.spin
  if (!spin) return
  const restaurant = spin.restaurant || restaurants.find(r => r.id === spin.winnerId) || { id: spin.winnerId, name: '삭제된 후보' }
  const result = { ...(spin.location?{location:spin.location}:{}), sequence: history.length, id: spin.id, room: key, restaurantId: spin.winnerId, restaurant: { ...restaurant }, at: spin.startedAt + spin.duration, actor: spin.actor }
  try {
    if (!history.some(r => r.id === spin.id)) { await store.append('history', result); history.push(result) }
    const angle = ((spin.endAngle % TAU) + TAU) % TAU
    const completedWheel = { spinId: spin.id, ids: [...spin.ids], restaurants: spin.restaurants || spin.ids.map(id => restaurants.find(r => r.id === id)).filter(Boolean), angle }
    await store.set('settings', settings({ [key]: { angle, activeSpin: null, completedWheel } }))
    state.completedWheel = completedWheel
    state.angle = angle; state.spin = null; state.lastResult = history.find(r => r.id === spin.id)
    broadcast('result', { room: key, result: withActor(state.lastResult), angle, completedWheel: state.completedWheel, serverNow: Date.now() })
  } catch (e) { storageError(e) }
}
for (const key of ROOM_IDS) if (rooms[key].spin) {
  if (!Array.isArray(rooms[key].spin.ids) || !Number.isFinite(rooms[key].spin.endAngle)) throw new Error('settings.json의 진행 중 회전 정보가 잘못되었습니다.')
  if (cloud.restore || Date.now() >= rooms[key].spin.startedAt + rooms[key].spin.duration) await finalizeSpin(key)
}
async function handleRequest(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    if(await handleAccount(req,res,{profiles,clients,connections,publishProfile}))return
    if(await handleChat(req,res,{chats,profiles,store,mutate,publish: row => {
      for (const peer of clients.values()) if (peer.profileId === row.profileId && peer.messageAt === row.at) peer.message = row.text
      broadcast('chat-update', { chat: profiles.current(row) })
      broadcast('people', { people: people() })
    }}))return
    if (url.pathname === '/api/timeline/history' || url.pathname === '/api/timeline/chat') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.setHeader('Cache-Control', 'no-store')
      if (req.method !== 'GET') { res.statusCode=405; res.setHeader('Allow','GET'); return res.end(JSON.stringify({error:'GET only'})) }
      try {
        const isHistory=url.pathname.endsWith('/history')
        const page=pageRecords(isHistory?history:chats,{before:url.searchParams.get('before'),after:url.searchParams.get('after'),limit:url.searchParams.get('limit')||50})
        page.items=page.items.map(row=>isHistory?withActor(row):profiles.current(row))
        return res.end(JSON.stringify(page))
      } catch(e) { res.statusCode=400; return res.end(JSON.stringify({error:e.message})) }
    }
    if (url.pathname === '/api/health') { res.setHeader('Content-Type', 'application/json'); return res.end(JSON.stringify({ ok: true, online: people().length,  revision: process.env.APP_REVISION || null })) }
    if (url.pathname === '/api/sharing-config' || url.pathname.startsWith('/api/results/')) {
      res.setHeader('Cache-Control','no-store');res.setHeader('Content-Type','application/json; charset=utf-8')
      if(req.method!=='GET'){res.statusCode=405;res.setHeader('Allow','GET');return res.end(JSON.stringify({error:'GET only'}))}
      if(url.pathname==='/api/sharing-config')return res.end(JSON.stringify(validateSharing(await readData('sharing',{}))))
      let id
      try{id=decodeURIComponent(url.pathname.slice('/api/results/'.length))}catch{res.statusCode=400;return res.end(JSON.stringify({error:'Invalid result ID'}))}
      const result=history.find(row=>row.id===id)
      if(!result){res.statusCode=404;return res.end(JSON.stringify({error:'Result not found'}))}
      const { sequence, ...sharedResult } = result
      return res.end(JSON.stringify(sharedResult))
    }
    if (url.pathname === '/api/state') { res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json; charset=utf-8'); return res.end(JSON.stringify(snapshot())) }
    if (url.pathname === '/api/places' || url.pathname === '/api/places/map') {
      res.setHeader('Cache-Control', 'no-store'); res.setHeader('Content-Type', 'application/json; charset=utf-8')
      const room=url.searchParams.get('room')||'all',query=(url.searchParams.get('q')||'').toLowerCase().slice(0,100)
      const radius=url.searchParams.get('radius')==='all'?Infinity:Math.max(0,Math.min(2,Number(url.searchParams.get('radius')??2)||0))
      const catalog=catalogView(),linked=new Map(catalog.filter(r=>r.sourceId).map(r=>[r.sourceId,r]))
      let rows=sourceIndex.places.map(r=>linked.has(r.sourceId)?{...r,...linked.get(r.sourceId),registered:true}:{...r,registered:false})
      rows.push(...catalog.filter(r=>!r.sourceId||!sourceLookup.has(r.sourceId)).map(r=>({...r,registered:true})))
      rows=rows.filter(r=>(room==='all'||r.room===room||placeRooms(r).includes(room))&&(distanceKm(r)===null||distanceKm(r)<=radius)&&(!query||[r.name,r.address,r.category].some(v=>String(v||'').toLowerCase().includes(query))))
      const visibility=url.searchParams.get('visibility'),category=url.searchParams.get('category')
      if(category)rows=rows.filter(r=>sourceLookup.get(r.sourceId)?.category===category)
      if(visibility==='visible')rows=rows.filter(r=>r.registered&&!r.excluded)
      if(visibility==='hidden')rows=rows.filter(r=>!r.registered||r.excluded)
      if(url.pathname.endsWith('/map'))return res.end(JSON.stringify(rows.filter(r=>distanceKm(r)!==null).map(r=>({id:r.id,name:r.name,lat:r.lat,lng:r.lng,excluded:!r.registered||r.excluded}))))
      rows.sort((a,b)=>(distanceKm(a)??Infinity)-(distanceKm(b)??Infinity)||a.name.localeCompare(b.name,'ko'))
      const page=Math.max(1,Math.floor(Number(url.searchParams.get('page'))||1)),pageSize=40
      const pageRows=rows.slice((page-1)*pageSize,page*pageSize)
      const originals={}
      for(const row of pageRows){
        const source=sourceLookup.get(row.sourceId)
        if(source) originals[row.sourceId]={name:source.category,code:source.categoryCode}
      }
      return res.end(JSON.stringify({originals,rows:pageRows.map(r=>({...r,distanceKm:distanceKm(r)})),total:rows.length,page,pageSize,categories:[...new Set(sourceIndex.places.map(r=>r.category))].sort(),sourceStatus:sourceStatus()}))
    }
    res.statusCode=404;res.end()
  } catch (e) { console.error(e); res.statusCode = 500; res.end('서버 오류') }
}
function leave(ws,p) { clients.delete(ws); broadcast('people', { people: people() }) }
function newPeer(req) {
  return { connectedAt:Date.now(),...describeAgent(req.headers['user-agent']),historyRecorded:false,ip: normalizeIp(req.socket.remoteAddress), id: randomUUID(), name: snackName(new Set(Object.values(profiles.entries).map(p=>p.name))), emoji: EMOJIS[randomInt(EMOJIS.length)], color: ['#e8553d','#3fa796','#4f86c6','#9a6ad1'][clients.size % 4], cursor: null, joined: false, message: '', messageAt: 0, lastCursor: 0, lastChat: 0, budget: 0, budgetAt: Date.now(), alive: true }
}
async function handleMessage(ws,p,raw,joinTimeout) {
    try {
      let m
      try { m = JSON.parse(raw.toString()) } catch { return error(ws, '잘못된 요청입니다.') }
      if (!m || typeof m !== 'object' || Array.isArray(m)) return error(ws, '잘못된 요청입니다.')
      const now = Date.now()
      if (now - p.budgetAt > 1000) { p.budgetAt = now; p.budget = 0 }
      if (++p.budget > 60) return
      if (m.type === 'join' || m.type === 'profile') {
        if (m.type === 'profile' && !p.joined) return
        let identity
        try {
          const known = profiles.entries[p.ip]
          const previous = known?.name || m.name || ''
          const legacy = /^친구 [0-9]{2}$/.test(previous) && !known?.customName
          const used = new Set(Object.entries(profiles.entries).filter(([key])=>key!==p.ip).map(([,v])=>v.name))
          if (m.type === 'join' && (legacy || (!known && (!previous || (snackNames.includes(previous) && used.has(previous)))))) {
            identity = await profiles.resolve(p.ip, {...m, name:snackName(used)}, p, true)
          } else identity = await profiles.resolve(p.ip, m, p, m.type === 'profile')
        }
        catch (e) { storageError(e); identity = { name: p.name, emoji: p.emoji } }
        if (ws.readyState !== WebSocket.OPEN) return
        p.joined = true; clearTimeout(joinTimeout)
        if (m.type === 'join') { const last = chats.findLast(row => row.profileId === identity.id); p.message = last ? last.text : ''; p.messageAt = last?.at || 0 }
        if(identity.id&&!p.historyRecorded){p.historyRecorded=true;connections.record({...p,ip:p.address??p.ip,profileId:identity.id}).catch(error=>console.error('접속 이력 저장 실패:',error.message))}
        publishProfile(p.ip,identity);return
      }
      if (!p.joined) return
      if (m.type === 'sync') return send(ws, 'state', snapshot())
      if (m.type === 'ping') return send(ws, 'clock', { serverNow: now, sentAt: m.sentAt })
      if (m.type === 'cursor') {
        if (m.visible && now - p.lastCursor < 40) return
        p.lastCursor = now
        p.cursor = m.visible && Number.isFinite(m.x) && Number.isFinite(m.y) ? { x: Math.max(0, Math.min(1, m.x)), y: Math.max(0, Math.min(1, m.y)) } : null
        broadcast('cursor', { id: p.id, cursor: p.cursor }, ws); return
      }
      if (m.type === 'chat') {
        const text = typeof m.text === 'string' ? m.text.trim() : ''
        if (text.length > 2000) return error(ws, '메시지는 2000자까지 입력할 수 있습니다.')
        if (!text) return
        if (now - p.lastChat < 600) return error(ws, '메시지는 잠깐 간격을 두고 보내주세요.')
        const id = typeof m.requestId === 'string' ? m.requestId.slice(0,80) : ''
        if (!id || requests.has('chat:' + id)) return
        p.lastChat = now; requests.set('chat:' + id, now)
        const row = { id: randomUUID(), text, at: now, personId: personId(p), profileId: p.profileId, name: p.name, emoji: p.emoji, color: p.color }
        await mutate(async () => { try {
          await store.append('chat', row); row.sequence=chats.length; chats.push(row)
          try { await profiles.rememberMessage(p.ip, text, now) } catch(e) { storageError(e) }
          for (const peer of clients.values()) if (peer.ip === p.ip) { peer.message = text; peer.messageAt = now }
          broadcast('chat', { chat: row }); broadcast('people', { people: people() })
        }
        catch(e) { requests.delete('chat:' + id); storageError(e) } })
        return
      }
      if(workspace && m.type==='location')return error(ws,'방을 만든 후에는 위치를 변경할 수 없어요.',m.requestId)
      if(workspace && m.type==='source-reload') {
        if(ROOM_IDS.some(key=>rooms[key].spin))return error(ws,'돌림판 회전이 끝난 뒤 변경해 주세요.')
        const index=await cloud.nearby(workspace.location,true)
        sourceIndex=index
        sourceLookup=new Map(index.places.map(p=>[p.sourceId,p]))
        for(const room of Object.values(rooms)){
          room.angle=0;room.completedWheel=null
        }
        await store.set('settings',settings())
        catalogVersion++
        broadcast('state',snapshot())
        return
      }
      if (m.type === 'source-reload') {
        if(!cloud.reload)return error(ws,'No source',m.requestId)
        if(sourceBusy)return error(ws,'이미 원본을 읽고 있습니다.',m.requestId)
        if(ROOM_IDS.some(key=>rooms[key].spin))return error(ws,'회전이 끝난 뒤 원본을 적용해 주세요.',m.requestId)
        sourceBusy=true;broadcast('source-status',{sourceStatus:sourceStatus()})
        try {
          const next=await cloud.reload()
          await mutate(async()=>{await store.set('source-index',next);sourceIndex=next;sourceLookup=new Map(next.places.map(r=>[r.sourceId,r]));for(const key of ROOM_IDS){rooms[key].completedWheel=null;rooms[key].angle=0}await store.set('settings',settings());catalogVersion++;broadcast('catalog',{restaurants:catalogView(),catalogVersion,rooms:roomSnapshots()})})
        }catch(e){console.error('원본 적용 실패:',e.message);error(ws,'원본 적용 실패: '+e.message,m.requestId)}
        finally{sourceBusy=false;broadcast('source-status',{sourceStatus:sourceStatus()})}
        return
      }
      if (m.type === 'catalog-save') {
        return await mutate(async () => {
          if (m.version !== catalogVersion) return error(ws, '다른 사람이 정보를 변경했습니다. 최신 목록에서 다시 수정해 주세요.', m.requestId)
          if (ROOM_IDS.some(key => rooms[key].spin)) return error(ws, '돌림판 회전이 끝난 뒤 정보를 변경해 주세요.', m.requestId)
          let next
          if (m.action === 'delete') {
            if (!restaurants.some(r => r.id === m.id)) return error(ws, '이미 삭제된 후보입니다.', m.requestId)
            next = restaurants.filter(r => r.id !== m.id)
          } else if (m.action === 'upsert' && m.restaurant && typeof m.restaurant === 'object') {
            const incoming={...m.restaurant}
            if(incoming.sourceId&&(typeof incoming.sourceId!=='string'||incoming.sourceId.length>100))return error(ws,'상가업소번호를 확인하세요.',m.requestId)
            const existing=restaurants.find(r=>r.id===incoming.id||(incoming.sourceId&&r.sourceId===incoming.sourceId))
            const source=incoming.sourceId&&sourceLookup.get(incoming.sourceId)
            if(incoming.sourceId&&!source&&!existing)return error(ws,'현재 원본에서 찾을 수 없는 가게입니다.',m.requestId)
            const candidate={...source,...existing,...incoming,id:existing?.id||source?.id||randomUUID()}
            if(candidate.sourceId)candidate.source='소상공인시장진흥공단 상가정보'
            next = existing ? restaurants.map(r => r.id === existing.id ? candidate : r) : [...restaurants, candidate]
          } else return error(ws, '등록 요청을 확인해 주세요.', m.requestId)
          try { next = validateRestaurants(next) } catch(e) { return error(ws, e.message, m.requestId) }
          // Persist the catalog first; UI success is sent only after the JSON is written.
          await store.set('restaurants', next)
          const previous = restaurants
          restaurants = next; catalogVersion++
          for (const key of ROOM_IDS) {
            rooms[key].selectedIds = next.filter(r => r.room === key && (rooms[key].selectedIds.includes(r.id) || !previous.some(old => old.id === r.id && old.room === key))).map(r => r.id)
            rooms[key].angle = 0; rooms[key].completedWheel = null
          }
          try { await store.set('settings', settings()) } catch(e) { storageError(e) }
          broadcast('catalog', { restaurants: catalogView(), catalogVersion, rooms: roomSnapshots(), requestId: m.requestId })
        })
      }
      const key = m.room ?? 'lunch'
      if (!ROOM_IDS.includes(key)) return error(ws, roomNames() + ' 중 하나를 선택해 주세요.')
      if(m.type==='room-options'){
        return await mutate(async()=>{
          const room=rooms[key]
          if(room.spin)return error(ws,'회전이 끝난 뒤 설정을 바꿔 주세요.')
          if(!validRadius(m.radiusKm)||!['visible','all'].includes(m.randomMode))return error(ws,'반경 또는 추첨 방식이 잘못되었습니다.')
          await store.set('settings',settings({[key]:{radiusKm:m.radiusKm,randomMode:m.randomMode,angle:0,completedWheel:null}}))
          room.radiusKm=m.radiusKm;room.randomMode=m.randomMode;room.angle=0;room.completedWheel=null
          broadcast('room-options',{rooms:roomSnapshots()})
        })
      }
      if (m.type === 'selection') {
        return await mutate(async () => {
          const state = rooms[key]
          if (state.spin) return error(ws, '회전이 끝난 뒤 후보를 변경해 주세요.')
          if (!restaurants.some(r => r.id === m.id && r.room === key) || typeof m.enabled !== 'boolean') return error(ws, '후보 선택 값이 잘못되었습니다.')
          const next = restaurants.filter(r => r.room === key && (r.id === m.id ? m.enabled : state.selectedIds.includes(r.id))).map(r => r.id)
          await store.set('settings', settings({ [key]: { selectedIds: next, angle: 0, completedWheel: null } }))
          state.selectedIds = next; state.angle = 0; state.completedWheel = null
          broadcast('selection', { room: key, selectedIds: next, angle: 0, rooms: roomSnapshots() })
        })
      }
      if (m.type === 'spin') {
        return await mutate(async () => {
          const id = typeof m.requestId === 'string' ? m.requestId.slice(0,80) : ''
          if (!id || requests.has(`spin:${key}:${id}`)) return
          const state = rooms[key]
          if (state.spin) return error(ws, '이미 돌리고 있어요. 결과를 함께 기다려주세요!')
          if(sourceBusy)return error(ws,'원본 적용이 끝난 뒤 돌려주세요.')
          const candidates=pool(key)
          if(candidates.length<2)return error(ws,'반경 안의 추첨 가능한 후보가 2곳 이상 필요합니다.')
          // Uniform subset then uniform winner keeps every candidate equally likely.
          const shown=state.randomMode==='all'?sample(candidates):candidates
          const spin={...(workspace?{location:workspace.location.name}:{}),...createSpin(shown.map(r=>r.id),state.angle,p,Number(process.env.SPIN_DURATION)||4200),room:key,restaurants:shown,poolSize:candidates.length}
          spin.restaurant={...shown.find(r=>r.id===spin.winnerId)}
          await store.set('settings', settings({ [key]: { activeSpin: spin } }))
          spin.startedAt = Date.now() + 180
          await store.set('settings', settings({ [key]: { activeSpin: spin } }))
          state.spin = spin; requests.set(`spin:${key}:${id}`, now)
          broadcast('spin', { room: key, spin, serverNow: Date.now() })
          cloud.schedule?.(() => mutate(() => finalizeSpin(key)), Math.max(0, spin.startedAt + spin.duration - Date.now()))
        })
      }
    } catch(e) { storageError(e) }
}
return { clients, requests, profiles, connections,
  drain: () => mutationQueue, handleMessage, handleRequest, newPeer, leave,
  version: () => catalogVersion, pending: () => Object.values(rooms).map(r=>r.spin).filter(Boolean) }
}
