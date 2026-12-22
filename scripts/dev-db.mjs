import {readFile} from 'node:fs/promises'
import {homedir} from 'node:os'
import path from 'node:path'
import {parseEnv} from 'node:util'
import {createClient} from '@supabase/supabase-js'

// No production URL or key fallback, even when running from a linked Vercel checkout.
export const devUrl='https://yjbukoljhaxigahsphbv.supabase.co'
export const devDir=path.join(process.env.LOCALAPPDATA||path.join(homedir(),'.config'),'itmwehategusik')
export async function devClient(){
  const file=path.join(devDir,'.env.dev')
  const key=parseEnv(await readFile(file,'utf8')).DEV_SUPABASE_SECRET_KEY?.trim()
  if(!key?.startsWith('sb_secret_'))throw Error('Set DEV_SUPABASE_SECRET_KEY in '+file)
  const db=createClient(devUrl,key,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {error}=await db.from('workspaces').select('slug').limit(1)
  if(error)throw Error('Development Supabase connection failed: '+error.code)
  return db
}
