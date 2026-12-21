import {createClient} from '@supabase/supabase-js'
import {cloudServer} from '../server/cloud-server.mjs'

const db=createClient(process.env.SUPABASE_URL.trim(),process.env.SUPABASE_SECRET_KEY.trim(),{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
})
export default cloudServer(db)
