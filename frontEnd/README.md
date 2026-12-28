# LyricFinder Web

从[仓库根目录](../README.md)运行 `pnpm dev` 启动前后端。仅开发页面时可以用 `pnpm --filter lyricfinder dev`，默认代理到本机 3030 端口。

- `src/styles/materials.css` 默认使用石墨黑灰渐变。在「工具 → 设置 → 背景颜色」中可选预设、自定义颜色或跟随系统。背景和其他播放器偏好一起保存在浏览器本地。系统的减少动效、减少透明度和高对比度偏好优先。
- `Main.vue` 在窄屏将侧栏切换为底部导航。播放器固定悬浮，页面可滚动至播放器下方。每个滚动容器末尾使用 `--scroll-tail`，使最后一行可滚至播放器上方。
- `MusicPlayer.vue` 将音频状态共享给底部和全屏控件。点击封面进入播放页，背景取自当前专辑封面。手机播放页上方可点按切换，或左滑看专辑、右滑看歌词。`CPage.vue` 将选择记在本机的 `lyricfinder.mobilePlayerView`，不影响桌面双栏布局。底部控件保持原位。播放列表从右侧滑入，按 Esc 逐层关闭。点击列表中的歌手或专辑可查看详情。
- 使用本地 Noto Sans SC 可变字体和 Lucide 图标，Vite 会将两者的许可证输出到 `static/licenses/`。
- `stores/` 分开保存个人会话、喜欢、播放队列与本地设置。`composables/usePlayback.ts` 负责切歌及取消过时请求。歌词显示与导出共用 `utils/lrc.ts`。
- `services/files.ts` 和 `tools/folder-lyrics.ts` 处理目录授权、候选排序与同名文件保护。浏览器本地设置中不保存网易云凭证。

视觉细节参考 Apple Human Interface Guidelines 的 [Materials](https://developer.apple.com/design/human-interface-guidelines/materials)、[Sidebars](https://developer.apple.com/design/human-interface-guidelines/sidebars) 与 [Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)。网页使用 CSS 实现效果，不依赖原生材质 API。
