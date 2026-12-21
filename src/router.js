import {prefix} from './services/workspace.js'
import { createRouter, createWebHistory } from 'vue-router'
import ProfilePage from './ProfilePage.vue'
import PlacesPage from './PlacesPage.vue'
import PreferencesPage from './PreferencesPage.vue'

export default createRouter({
  history: createWebHistory(typeof location!=='undefined' && location.pathname==='/'?'/':prefix||'/'),
  routes: [
    { path: '/tree', alias:'/christmas', component: () => import('./ChristmasPage.vue') },
    ...['/', '/coffee', '/lunch', '/dinner'].map(path=>({path,component:{render:()=>null}})),
    { path: '/profile', component: ProfilePage },
    { path: '/places', component: PlacesPage },
    { path: '/settings', component: PreferencesPage }
  ],
  scrollBehavior: () => ({ top: 0 })
})
