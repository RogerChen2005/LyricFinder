import type { RouteRecordRaw } from 'vue-router'
import { createRouter, createWebHashHistory } from 'vue-router'
import Main from './components/Main.vue'
import home from './components/HomePage.vue'

const search = () => import('./components/SearchPage.vue')
const ToolsMain = () => import('./tools/Tools.vue')
const tools = () => import('./components/ToolsPage.vue')
const list = () => import('./components/SongList.vue')
const user = () => import('./components/UserPage.vue')
const download = () => import('./components/DownloadPage.vue')

const login = () => import('./components/UserLogin.vue')
const album = () => import('./components/display/album.vue')
const playlist = () => import('./components/display/playlist.vue')
const artist = () => import('./components/display/artist.vue')
const about = () => import('./components/display/about.vue')

const routes: RouteRecordRaw[] = [
  {
    path: '/', component: Main, children: [
      { path: 'tools', component: tools },
      { path: '/', component: home },
      { path: 'list', component: list },
      { path: 'local', component: () => import('./local/LibraryPage.vue') },
      { path: 'search/:kind(all|song|album|list|artist)', component: search },
      { path: 'user', component: user },
      { path: 'download', component: download },
      { path: 'album', component: album },
      { path: 'playlist', component: playlist },
      { path: 'artist', component: artist },
      { path: 'about', component: about },
    ]
  },
  { path: '/tools/:name', component: ToolsMain },
  { path: '/login', component: login },
]

export default createRouter({
  history: createWebHashHistory(),
  routes
})
