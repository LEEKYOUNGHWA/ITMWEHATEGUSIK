import {combine,split} from '../server/relations.mjs'
import {LOCATIONS} from '../shared/places.mjs'
import {ROOM_IDS} from '../shared/rooms.mjs'

export async function memorySpaces(source) {
  const spaces=new Map(), records=new Map()
  async function create(slug,name,location=LOCATIONS[0]){
    const workspace={slug,name,location,locations:LOCATIONS.some(p=>p.name===location.name)?[]:[location]}
    const rooms=Object.fromEntries(ROOM_IDS.map(id=>[id,{randomMode:'all',selectedIds:[]}]))
    const initial={'settings':{rooms},'restaurants':[]}
    const rows=split({records:initial})
    if(spaces.has(slug))throw Object.assign(Error('duplicate'),{code:'EEXIST'})
    records.set(slug,{workspace,rows})
    spaces.set(slug,workspace)
    return workspace
  }
  if(!spaces.has('itm'))await create('itm','강서타워')
  if(!spaces.has('wonseo'))await create('wonseo','원서빌딩',LOCATIONS[1])
  return {
    create, list:()=>[...spaces.values()].map(({slug,name,location})=>({slug,name,location:location.name})),
    async open(slug){
      if(!spaces.has(slug))return null
      const {rows,workspace}=structuredClone(records.get(slug))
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
          records.set(slug,structuredClone({workspace:state.workspace,rows}))
          current={revision:previous.revision+1,state}
          spaces.set(slug,state.workspace)
          return {data:true}
        }
      }
    }
  }
}
