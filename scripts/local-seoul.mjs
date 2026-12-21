import { importSource } from '../server/source.mjs'
import { writeFile,rename,mkdir } from 'node:fs/promises'
import path from 'node:path'
const file=process.argv[2]
if(!file)throw Error('서울 CSV 경로를 지정하세요.')
const output=path.resolve(process.env.LOCALAPPDATA||'.dev-data','itmwehategusik','seoul-index.json')
await mkdir(path.dirname(output),{recursive:true})
const {metadata,places}=await importSource(file,'config/source-categories.json',{citywide:true})
if(places.length<50000)throw Error('서울 전체 음식업 자료인지 확인하세요.')
const rows=places.map(({sourceId,name,address,category,categoryCode,lat,lng})=>[sourceId,name,address,category,categoryCode,lat,lng])
await writeFile(output+'.tmp',JSON.stringify({metadata,rows}))
await rename(output+'.tmp',output)
console.log(metadata,output)
