import {scoped,lobby,legacy,slug,prefix} from './services/workspace.js'
import Lobby from './Lobby.vue'
import { createApp } from 'vue'
import App from './App.vue'
import ResultShare from './ResultShare.vue'
import './assets/styles/index.css'
import { DEFAULT_THEME, validTheme } from '../shared/themes.mjs'
import { readPreference } from './services/browserPreferences.js'
const initialTheme = readPreference('lunch-theme', DEFAULT_THEME)
document.documentElement.dataset.theme = validTheme(initialTheme) ? initialTheme : DEFAULT_THEME
const resultId=new URLSearchParams(location.search).get('result')
if(scoped && /^\/itm(?:\/|$)/.test(location.pathname))location.replace(location.href.replace(location.origin+'/itm',location.origin+'/gangseo'))
else if(scoped && legacy) location.replace(prefix+location.pathname.replace('/christmas','/lunch')+location.search)
else if(scoped && lobby && !resultId)createApp(Lobby).mount('#app')
else if(resultId)createApp(ResultShare,{resultId}).mount('#app')
else start()
async function start(){
 if(scoped){
   const rooms=await fetch('/api/workspaces').then(r=>r.json()).catch(()=>[])
   if(!rooms.some(r=>r.slug===slug)){createApp(Lobby,{missing:slug}).mount('#app');return}
 }
 const {default:router}=await import('./router.js')
 const app=createApp(App).use(router)
 await router.isReady()
 app.mount('#app')
}
