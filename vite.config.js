import { defineConfig, normalizePath } from 'vite'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import {designPage} from './scripts/design-page.mjs'
// Scope private directories to this checkout, including releases inside .deploy.
const root = normalizePath(fileURLToPath(new URL('.', import.meta.url))).replace(/\/$/, '')
const privatePaths = ['.git', 'data', '.deploy', '.dev-data', 'config', 'server', 'tests', 'scripts', 'supabase'].map(dir => `${root}/${dir}/**`)
export default defineConfig({
  define: { 'import.meta.env.VITE_WHEEL_CLOUD': JSON.stringify(process.env.VERCEL === '1' || process.env.VITE_WHEEL_CLOUD === '1' ? '1' : '0') },
  plugins: [vue(), designPage(), {
    name:'private-paths',
    configureServer(server){
      server.middlewares.use((req,res,next)=>{
        if(/^\/(data|config|server|scripts|tests|supabase|\.dev-data|\.deploy)(\/|$)/.test(req.url)){
          res.statusCode=404
          return res.end()
        }
        next()
      })
    }
  }],
  server: {
    allowedHosts: true,
    // Polling avoids Windows EBUSY errors while Git or an editor replaces files.
    watch: { usePolling: true, interval: 300, ignored: [...privatePaths, '**/.gitattributes', '**/.gitignore'] },
    fs: { strict: true, allow: [root], deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git', ...privatePaths] }
  },
  build: { outDir: 'dist' }
})
