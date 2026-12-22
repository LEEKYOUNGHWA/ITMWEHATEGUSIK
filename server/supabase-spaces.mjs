import {readFile} from 'node:fs/promises'
import {isDeepStrictEqual} from 'node:util'
import {roomsForPlace} from '../shared/rooms.mjs'
import {distanceKm} from '../shared/places.mjs'
import {combine,delta} from './relations.mjs'

async function checked(query){
  const {data,error}=await query
  if(error)throw error
  return data
}

export function supabaseSpaces(db) {
  const categories=readFile(new URL('../config/source-categories.json',import.meta.url),'utf8').then(JSON.parse)
  return {
    async list(){
      return checked(db.from('workspaces').select('slug,name,location:location_name,lat,lng').order('created_at'))
    },
    async create(space,title,point){
      await checked(db.rpc('wheel_new_at',{space,title,point}))
    },
    async open(space){
      if(!await checked(db.from('workspaces').select('slug').eq('slug',space).maybeSingle()))return null
      let source,metadata,active
      return {
        async read(cache){
          if(cache){
            const sync=await checked(db.from('wheel_sync').select('revision,active').eq('workspace_id',space).single())
            if(sync.revision===cache.revision && active===sync.active)return cache
          }
          const [rows,locations,release]=await Promise.all([
            checked(db.rpc('wheel_read',{space})),
            checked(db.from('locations').select('name,lat,lng').eq('workspace_id',space).order('name')),
            checked(db.from('source_release').select('metadata').eq('id',1).single())
          ])
          if(!rows)throw Error('Missing workspace')
          active=rows.meta.active
          metadata=release.metadata
          const {slug,name,location_name,lat,lng}=rows.workspace
          const state=combine(rows)
          state.workspace={slug,name,location:{name:location_name,lat,lng},locations}
          return {revision:rows.meta.revision,state}
        },
        async nearby(point,reload){
          if(!metadata)return {metadata:null,places:[]}
          const key=[metadata.sha256,point.lat,point.lng].join('/')
          if(!reload&&source?.key===key)return source.index
          const rows=await checked(db.rpc('wheel_nearby',{batch_id:metadata.sha256,x:point.lng,y:point.lat}))
          const rules=await categories
          const places=rows.map(([sourceId,name,address,category,categoryCode,lat,lng])=>{
            const rooms=roomsForPlace({name,categoryCode},rules)
            return {id:'source_'+sourceId,sourceId,name,address,category,categoryCode,lat,lng,
              rooms,room:rooms[0]||null,distanceKm:distanceKm({lat,lng},point)}
          }).sort((a,b)=>a.distanceKm-b.distanceKm)
          source={key,index:{metadata:{...metadata,count:places.length},places}}
          return source.index
        },
        async commit(previous,state,packets){
          if(!active)throw Error('Read-only mirror. Finish database cutover before enabling writes.')
          const changes=delta(previous.state,state)
          if(!isDeepStrictEqual(previous.state.workspace.location,state.workspace.location))throw Error('Workspace location is fixed')
          return db.rpc('wheel_apply',{space,expected:previous.revision,changes,packets})
        }
      }
    }
  }
}
