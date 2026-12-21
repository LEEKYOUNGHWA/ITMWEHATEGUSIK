import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { prepareDevelopmentData } from './dev-data.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const { dataDir, catalogFile } = await prepareDevelopmentData(root)
process.env.PORT = '3001'
process.env.DATA_DIR = dataDir
process.env.RESTAURANTS_FILE = catalogFile
process.env.APP_DEVELOPMENT = '1'
// The development process must not inherit deployment runner lifecycle settings.
delete process.env.AUTO_DEPLOY_MANAGED
delete process.env.APP_REVISION
if (!process.argv.includes('--dev')) process.argv.push('--dev')
const {createServer}=await import('vite')
const {localSpaces}=await import('../server/local-spaces.mjs')
const {workspaceServer}=await import('../server/workspaces.mjs')
const spaces=await localSpaces(dataDir)
const server=workspaceServer(spaces,null,(req,res)=>vite.middlewares(req,res))
const vite=await createServer({root,configLoader:'native',server:{middlewareMode:true,hmr:{server}},appType:'spa'})
server.listen(3001,'127.0.0.1',()=>console.log('Local rooms http://localhost:3001',dataDir))
