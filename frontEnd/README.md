# LyricFinder Web

从[仓库根目录](../README.md)运行 `pnpm dev` 启动前后端。仅开发页面时可以用 `pnpm --filter lyricfinder dev`，默认代理到本机 3030 端口。

- `src/styles/materials.css` 管理浅色、深色、玻璃材质与减少动效、减少透明度、高对比度偏好。导航、搜索和悬浮播放器使用背景模糊，密集的曲目列表使用较稳定的底色。
- `Main.vue` 在窄屏将侧栏切换为底部导航。播放器展开时保留底部空间。曲目表会在紧凑宽度改为双行列表，触控菜单提供与桌面右键相同的操作。
- `stores/` 分开保存个人会话、喜欢、播放队列与本地设置。`composables/usePlayback.ts` 负责切歌及取消过时请求。歌词显示与导出共用 `utils/lrc.ts`。
- `services/files.ts` 和 `tools/folder-lyrics.ts` 处理目录授权、候选排序与同名文件保护。浏览器本地设置中不保存网易云凭证。

视觉细节参考 Apple Human Interface Guidelines 的 [Materials](https://developer.apple.com/design/human-interface-guidelines/materials)、[Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) 与 [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)。网页使用 CSS 实现效果，不依赖原生材质 API。
