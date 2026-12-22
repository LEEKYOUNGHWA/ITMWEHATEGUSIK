// Temporary fixtures only. No application entry point uses filesystem persistence.
import {createEngine} from '../server/engine.mjs'
import {Store,readLines} from './fixture-store.mjs'
import {readJson} from '../server/model.mjs'
import {importInWorker} from '../server/source.mjs'
import {TOWER} from './places.mjs'
import path from 'node:path'
import http from 'node:http'
import {WebSocketServer} from 'ws'
const dataDir=process.env.DATA_DIR
if(!dataDir||process.env.PORT!=='0')throw Error('Expected isolated test directory')
const root=process.cwd(),store=new Store(dataDir),clients=new Map()
const categoryFile=path.join(root,'config/source-categories.json')
const files={}
for(const key of ['settings','profiles','sharing','source-index','restaurants'])files[key]=await store.get(key+'.json',null)
for(const key of ['history','chat'])files[key]=await readLines(path.join(dataDir,key+'.jsonl'))
const server=http.createServer(),wss=new WebSocketServer({noServer:true,maxPayload:16384})
const {handleRequest,newPeer,leave,handleMessage}=await createEngine({records:files,store,clients,center:TOWER,
  reload:()=>importInWorker(path.join(dataDir,'source','seoul.csv'),categoryFile,{center:TOWER}),
  schedule:(callback,delay)=>setTimeout(callback,delay),restore:true})
const dev=process.argv.includes('--dev')
if(dev){
  const {createServer}=await import('vite')
  const vite=await createServer({root,configLoader:'native',server:{middlewareMode:true,hmr:{server}},appType:'spa'})
  server.on('request',(req,res)=>vite.middlewares(req,res))
}else server.on('request',handleRequest)
server.on('upgrade', (req, socket, head) => {
  if (req.url?.split('?')[0] !== '/ws') return // Vite handles its own HMR socket.
  if (req.headers.origin) { try { if (new URL(req.headers.origin).host !== req.headers.host) return socket.destroy() } catch { return socket.destroy() } }
  wss.handleUpgrade(req, socket, head, ws => wss.emit('connection', ws, req))
})

wss.on('connection', (ws, req) => {
  const p = newPeer(req)
  clients.set(ws, p)
  const joinTimeout = setTimeout(() => { if (!p.joined) ws.close(1008, 'join timeout') }, 10000)
  ws.on('pong', () => { p.alive = true })
  ws.on('error', () => {})
  ws.on('close', () => { clearTimeout(joinTimeout); leave(ws,p) })
  ws.on('message', raw => handleMessage(ws,p,raw,joinTimeout))
})
server.listen(0,'127.0.0.1',()=>console.log('localhost:'+server.address().port))
