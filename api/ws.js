import {createClient} from '@supabase/supabase-js'
import {workspaceServer} from '../server/workspaces.mjs'
import {supabaseSpaces} from '../server/supabase-spaces.mjs'

const db=createClient(process.env.SUPABASE_URL.trim(),process.env.SUPABASE_SECRET_KEY.trim(),{
  auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}
})
export default workspaceServer(supabaseSpaces(db),db)
