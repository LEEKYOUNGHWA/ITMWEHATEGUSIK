import {readFile,writeFile,mkdir,rename,readdir} from 'node:fs/promises'
import path from 'node:path'
import {combine,split} from './relations.mjs'
import {LOCATIONS,distanceKm} from '../shared/places.mjs'
import {roomsForPlace,ROOM_IDS} from '../shared/rooms.mjs'
import {readJson} from './model.mjs'

const cityFile=path.resolve(process.env.LOCALAPPDATA||'.dev-data','itmwehategusik','seoul-index.json')
export async function localSource(dataDir,file=cityFile) {
  const categories=await readJson('config/source-categories.json')
  let grid, metadata
  const cell=(a,b)=>Math.floor(a*40)+':'+Math.floor(b*40)
  async function refresh(){
    const city=await readJson(file,null)
    const data=city||await readJson(path.join(dataDir,'source-index.json'))
    const next=new Map()
    for(const row of data.rows||data.places) {
      const lat=city?row[5]:row.lat, lng=city?row[6]:row.lng
      const key=cell(lat,lng)
      if(!next.has(key))next.set(key,[])
      next.get(key).push(row)
    }
    metadata={...data.metadata,citywide:!!city}
    grid=next
  }
  await refresh()
  return async (point,reload=false)=>{
    if(reload)await refresh()
    const places=[]
    for(let i=-1;i<=1;i++)for(let j=-2;j<=2;j++){
      for(const row of grid.get(cell(point.lat+i/40,point.lng+j/40))||[]){
        const [sourceId,name,address,category,categoryCode,lat,lng]=Array.isArray(row)?row:[row.sourceId,row.name,row.address,row.category,row.categoryCode,row.lat,row.lng]
        const distance=distanceKm({lat,lng},point)
        if(distance>2)continue
        const rooms=roomsForPlace({name,categoryCode},categories)
        places.push({id:'source_'+sourceId,sourceId,name,address,category,categoryCode,lat,lng,rooms,room:rooms[0]||null,distanceKm:distance})
      }
    }
    places.sort((a,b)=>a.distanceKm-b.distanceKm)
    return {metadata:{...metadata,count:places.length},places}
  }
}

export async function localSpaces(dataDir,lookup) {
  const root=path.join(dataDir,'workspaces')
  await mkdir(root,{recursive:true})
  const source=lookup||await localSource(dataDir)
  const file=slug=>path.join(root,'room-'+slug+'.json')
  const spaces=new Map()
  for(const entry of await readdir(root)){
    if(!/^room-[a-z0-9-]+\.json$/.test(entry))continue
    const {workspace}=JSON.parse(await readFile(path.join(root,entry),'utf8'))
    spaces.set(workspace.slug,workspace)
  }
  async function create(slug,name,location=LOCATIONS[0]){
    const workspace={slug,name,location,locations:LOCATIONS.some(p=>p.name===location.name)?[]:[location]}
    const rooms=Object.fromEntries(ROOM_IDS.map(id=>[id,{randomMode:'all',selectedIds:[]}]))
    const files={'settings.json':{rooms},'restaurants.json':[],'christmas.json':{revision:0,admissionSequence:0,items:[]}}
    const rows=split({files})
    await writeFile(file(slug),JSON.stringify({workspace,rows}),{flag:'wx'})
    spaces.set(slug,workspace)
    return workspace
  }
  if(!spaces.has('itm'))await create('itm','강서타워')
  if(!spaces.has('wonseo'))await create('wonseo','원서빌딩',LOCATIONS[1])
  return {
    create, list:()=>[...spaces.values()].map(({slug,name,location})=>({slug,name,location:location.name})),
    async open(slug){
      if(!spaces.has(slug))return null
      const {rows,workspace}=JSON.parse(await readFile(file(slug),'utf8'))
      let current={revision:0,state:{...combine(rows),peers:[],workspace}},cached
      return {
        local:true, read:()=>current,
        async nearby(point,reload){
          const key=point.lat+':'+point.lng
          if(reload||cached?.key!==key)cached={key,index:await source(point,reload)}
          return cached.index
        },
        async commit(previous,state){
          if(current.revision!==previous.revision)return {data:false}
          const rows=split(state)
          rows.meta.peers=[]
          const temp=file(slug)+'.tmp'
          await writeFile(temp,JSON.stringify({workspace:state.workspace,rows}))
          await rename(temp,file(slug))
          current={revision:previous.revision+1,state}
          spaces.set(slug,state.workspace)
          return {data:true}
        }
      }
    }
  }
}
