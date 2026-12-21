import { networkInterfaces } from 'node:os'
import { createEngine } from './engine.mjs'
const {server,port,clients,requests,spinTimers,connectionCleanup,vite,profiles,store,catalogStore,connections,drain} = await createEngine()
let shuttingDown=false
const heartbeat = setInterval(() => {
  for (const [ws, p] of clients) { if (!p.alive) { ws.terminate(); continue } p.alive = false; ws.ping() }
  for (const [key, at] of requests) if (Date.now() - at > 3600000) requests.delete(key)
}, 15000)
server.on('error', e => { console.error(e.code === 'EADDRINUSE' ? `${port}번 포트를 다른 프로그램이 사용 중입니다. PORT를 변경하세요.` : e); process.exit(1) })
await new Promise(resolve => server.listen(port, '0.0.0.0', resolve))
console.log(`\n☕🍚 GS강서타워 커피·점심방\n  내 PC: http://localhost:${server.address().port}`)
for (const net of Object.values(networkInterfaces()).flat()) if (net?.family === 'IPv4' && !net.internal) console.log(`  사내 접속: http://${net.address}:${server.address().port}`)
console.log(`  저장 위치: ${store.directory}\n  종료: Ctrl+C\n`)
async function shutdown() {
  if (shuttingDown) return
  shuttingDown = true; clearInterval(heartbeat)
  for (const timer of spinTimers.values()) clearTimeout(timer)
  for (const ws of clients.keys()) ws.close(1001, 'server shutdown')
  clearInterval(connectionCleanup);await connections.queue;await drain(); await profiles.queue; await store.queue; await catalogStore.queue
  if (vite) await vite.close()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(0), 2000).unref()
}
process.on('SIGINT', shutdown); process.on('SIGTERM', shutdown)


// Only the local deployment runner owns this private stdin channel.
if (process.env.AUTO_DEPLOY_MANAGED === '1') {
  let input = ''
  process.stdin.setEncoding('utf8')
  process.stdin.on('data', chunk => {
    input += chunk
    let newline
    while ((newline = input.indexOf('\n')) !== -1) {
      const command = input.slice(0, newline).trim()
      input = input.slice(newline + 1)
      if (command === 'shutdown') void shutdown()
    }
    if (input.length > 1024) input = ''
  })
  process.stdin.on('end', () => void shutdown())
  process.stdin.resume()
}
