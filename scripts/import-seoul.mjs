import {importSource} from '../server/source.mjs'
import {createClient} from '@supabase/supabase-js'
import {setTimeout as sleep} from 'node:timers/promises'
const [file,flag,region='seoul']=process.argv.slice(2)
if(!['seoul','busan'].includes(region))throw Error('Expected seoul or busan')
const city=region==='busan'?'부산광역시':'서울특별시'
if(!file) throw Error('Provide a regional CSV file path')
const {places,metadata}=await importSource(file,'config/source-categories.json',{citywide:true,city})
metadata.region=region
if(places.length<50000)throw Error('Not a full regional dataset')
console.log(metadata)
if(!['--publish','--dev'].includes(flag))process.exit(0)
const db=flag==='--dev'?await (await import('./dev-db.mjs')).devClient():createClient(process.env.SUPABASE_URL,process.env.SUPABASE_SECRET_KEY)
const batch=metadata.sha256
const pageSize=1000
let offset=0
async function upload(){
  while(offset<places.length){
    const start=offset;offset+=pageSize
    const rows=places.slice(start,start+pageSize).map(({sourceId,name,address,category,categoryCode,lat,lng})=>
      ({batch,source_id:sourceId,name,address,category,category_code:categoryCode,lat,lng}))
    for(let i=0;i<5;i++){
      const {error}=await db.from('source_restaurants').upsert(rows,{onConflict:'batch,source_id',ignoreDuplicates:true})
      if(!error) break
      if(i===4)throw Error(error.code+' '+error.message)
      await sleep(500*2**i)
    }
    if(start%20000===0)console.log('batch',start)
  }
}
await Promise.all([upload(),upload(),upload(),upload()])
const {error}=await db.rpc('wheel_publish_source',{info:metadata})
if(error)throw Error(error.message)
console.log('Published',metadata.count)
