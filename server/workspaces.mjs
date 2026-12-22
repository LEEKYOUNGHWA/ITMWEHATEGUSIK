import http from 'node:http'
import {cloudServer} from './cloud-server.mjs'
import {cleanLocation,LOCATIONS} from '../shared/places.mjs'

const reserved=new Set(['api','design','assets','settings','profile','places','christmas','tree','server','config','data','src','tests','scripts','dist','public'])
export const validSlug=slug=>typeof slug==='string'&&/^[a-z0-9][a-z0-9-]{0,39}$/.test(slug)&&!reserved.has(slug)
export function workspaceServer(spaces,db=null,frontend=null) {
  const running=new Map()
  async function get(slug) {
    if(slug==='gangseo')slug='itm' // Keep the existing database and file keys.
    if(!validSlug(slug))return
    if(!running.has(slug)){
      const opening=spaces.open(slug).then(store=>store?cloudServer(db,store):null)
      running.set(slug,opening)
      try{if(!await opening)running.delete(slug)}catch(e){running.delete(slug);throw e}
      return opening
    }
    return running.get(slug)
  }
  const server=http.createServer(async(req,res)=>{
    const send=(status,value)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify(value))
    }
    try{
      const url=new URL(req.url,'http://localhost')
      if(!url.pathname.startsWith('/api/'))return frontend?frontend(req,res):send(404,{})
      const route=url.searchParams.get('wheelRoute')||url.pathname.slice(5)
      if(route==='workspaces'){
        if(req.method==='GET')return send(200,(await spaces.list()).map(room=>room.slug==='itm'?{...room,slug:'gangseo'}:room))
        if(req.method!=='POST')return send(405,{})
        if(!req.headers.origin||new URL(req.headers.origin).host!==req.headers.host)return send(403,{})
        let body=''
        req.setEncoding('utf8')
        for await(const chunk of req){body+=chunk;if(body.length>2048)return send(413,{})}
        let data
        try{data=JSON.parse(body)}catch{return send(400,{error:'입력 내용을 확인하세요.'})}
        const {slug,name}=data||{}
        if(!validSlug(slug)||typeof name!=='string'||!name.trim()||name.trim().length>40)return send(400,{error:'방 이름이나 주소를 확인하세요. 이미 쓰는 메뉴 주소는 사용할 수 없어요.'})
        if(slug==='gangseo'||slug==='itm')return send(409,{error:'이미 사용 중인 주소입니다.'})
        const point=cleanLocation(data.location===undefined?LOCATIONS[0]:data.location)
        if(!point)return send(400,{error:'위치 이름과 위도·경도를 확인해 주세요.'})
        try{await spaces.create(slug,name.trim(),point)}
        catch(e){if(['EEXIST','23505'].includes(e.code))return send(409,{error:'이미 사용 중인 주소입니다.'});throw e}
        return send(201,{slug})
      }
      const room=await get(req.headers['x-wheel-space']||'itm')
      if(!room)return send(404,{error:'방을 찾지 못했어요.'})
      room.emit('request',req,res)
    }catch(e){console.error(e.message);send(500,{error:'방을 불러오지 못했어요.'})}
  })
  server.on('upgrade',async(req,socket,head)=>{
    const url=new URL(req.url,'http://localhost')
    if(!['/ws','/api/ws'].includes(url.pathname))return
    try{
      const room=await get(url.searchParams.get('space')||'itm')
      if(!room)return socket.destroy()
      room.emit('upgrade',req,socket,head)
    }catch{socket.destroy()}
  })
  return server
}
