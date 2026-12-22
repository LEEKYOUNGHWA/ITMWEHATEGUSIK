import {cursorInterval} from '../shared/presence.mjs'

export function cursorRelay(sockets, rpc) {
  const local=new Map(), remote=new Map()
  let nodes=[], peers=0, busy=false, next=0, credit=0, day=-1, remoteLimit=false, localLimit=false
  const put=(map,id,value)=>map.set(id,value)
  function cursor(id,m) {
    if(peers<2 || localLimit) return
    const point=m.visible && Number.isFinite(m.x) && Number.isFinite(m.y)
      ? [m.x,m.y].map(x=>Math.round(Math.max(0,Math.min(1,x))*1000)) : null
    put(local,id,point)
    if(nodes.length && !remoteLimit) put(remote,id,point)
  }
  async function flush(now=Date.now()) {
    if(busy) return
    const today=Math.floor(now/86400000)
    if(day!==today) { day=today; credit=0; localLimit=remoteLimit=false }
    if(!local.size && !remote.size) return
    busy=true
    try {
      const batch=[...local]; local.clear()
      if(batch.length && !localLimit && credit<batch.length*sockets.size*256) {
        const result=await rpc({lease:true,nodes:[],points:[]})
        if(result==='ok') credit+=1000000
        else { localLimit=true; remote.clear(); return }
      }
      for(const [id,xy] of batch) {
        const raw=JSON.stringify({type:'cursor',id,cursor:xy?{x:xy[0]/1000,y:xy[1]/1000}:null})
        for(const [to,ws] of sockets) {
          if((ws.personId ?? to)===id || ws.readyState!==1 || ws.bufferedAmount>65536 || credit<256) continue
          credit-=256
          ws.send(raw)
        }
      }
      if(remote.size && now>=next && nodes.length && !remoteLimit) {
        next=now+Math.max(2000,peers*160)
        const points=[...remote];remote.clear()
        if(await rpc({lease:false,nodes,points})==='limit') remoteLimit=true
      }
    } finally { busy=false }
  }
  return {cursor,flush,
    receive(points){if(!localLimit) for(const [id,xy] of points) put(local,id,xy)},
    update(count,targets){peers=count;nodes=targets;if(!nodes.length)remote.clear()},
    interval(){return cursorInterval(peers)}
  }
}
