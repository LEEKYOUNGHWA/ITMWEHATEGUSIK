import { fileURLToPath } from 'node:url'
import { devClient } from './dev-db.mjs'

const root = fileURLToPath(new URL('../',import.meta.url))
const db = await devClient()
process.env.PORT = '3001'
process.env.APP_DEVELOPMENT = '1'
// The development process must not inherit deployment runner lifecycle settings.
delete process.env.AUTO_DEPLOY_MANAGED
delete process.env.APP_REVISION
if (!process.argv.includes('--dev')) process.argv.push('--dev')
const {createServer}=await import('vite')
const {supabaseSpaces}=await import('../server/supabase-spaces.mjs')
const {workspaceServer}=await import('../server/workspaces.mjs')
const spaces=supabaseSpaces(db)
const server=workspaceServer(spaces,db,(req,res)=>vite.middlewares(req,res))
const vite=await createServer({root,configLoader:'native',server:{middlewareMode:true,hmr:{server}},appType:'spa'})
server.listen(3001,'127.0.0.1',()=>console.log('Development Supabase http://localhost:3001'))
