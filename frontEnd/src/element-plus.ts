import type { App } from 'vue'
import {
  ElAlert, ElAvatar, ElBadge, ElButton, ElContainer, ElDialog, ElEmpty, ElInput,
  ElLink, ElLoading, ElMessage, ElMessageBox, ElNotification, ElPagination,
  ElRadio, ElTable, ElTabs, ElTag, ElText,
} from 'element-plus'
import 'element-plus/es/components/alert/style/css'
import 'element-plus/es/components/avatar/style/css'
import 'element-plus/es/components/badge/style/css'
import 'element-plus/es/components/button/style/css'
import 'element-plus/es/components/container/style/css'
import 'element-plus/es/components/dialog/style/css'
import 'element-plus/es/components/empty/style/css'
import 'element-plus/es/components/input/style/css'
import 'element-plus/es/components/link/style/css'
import 'element-plus/es/components/loading/style/css'
import 'element-plus/es/components/message/style/css'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/notification/style/css'
import 'element-plus/es/components/pagination/style/css'
import 'element-plus/es/components/radio-group/style/css'
import 'element-plus/es/components/table/style/css'
import 'element-plus/es/components/tabs/style/css'
import 'element-plus/es/components/tag/style/css'
import 'element-plus/es/components/text/style/css'
import 'element-plus/theme-chalk/dark/css-vars.css'

export function installElementPlus(app: App) {
  // Component plugins also install their children, e.g. ElTableColumn and ElTabPane.
  for (const plugin of [
    ElAlert, ElAvatar, ElBadge, ElButton, ElContainer, ElDialog, ElEmpty, ElInput,
    ElLink, ElLoading, ElMessage, ElMessageBox, ElNotification, ElPagination,
    ElRadio, ElTable, ElTabs, ElTag, ElText,
  ]) app.use(plugin)
}
