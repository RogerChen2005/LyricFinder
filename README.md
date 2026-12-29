# LyricFinder

LyricFinder 由一个为本地音乐匹配歌词的脚本发展而来。现在可以在浏览器里搜索网易云音乐、查看同步歌词、管理自己的歌单，也可以给本地音频批量匹配 LRC。Web 版使用 Vue 3、Pinia、Vite、Fastify 和 TypeScript。

## 运行 Web 版

使用 Node.js 24（最低 22.12）和 pnpm 10.33.0。所有命令从仓库根目录执行。使用 Corepack 时可以把下文的 `pnpm` 换成 `corepack pnpm`。

```sh
corepack enable
pnpm install --frozen-lockfile
pnpm dev
```

打开 Vite 输出的地址，通常是 `http://localhost:5173`。开发服务器把 `/api` 转发到 `127.0.0.1:3030`。不配置账号也能启动，曲库可用范围取决于上游。按 `/` 聚焦搜索框，支持搜索关键词或粘贴网易云歌手、专辑和歌单链接。

## 本地音乐库

打开 **本地 → 添加文件夹**（`#/local`）即可使用，无需登录。推荐用桌面 Chrome 或 Edge 访问 HTTPS 站点或 localhost。支持 File System Access API 的浏览器可以记住多个文件夹。首次扫描只申请读取权限，递归识别子目录中的 MP3、FLAC、M4A、WAV、OGG、Opus、OGA、AAC 和 WebM。实际可播放的编码取决于浏览器。

- **浏览和播放**　按歌曲、专辑或歌手浏览，支持收藏、最近播放、本地歌单和随机播放。本地歌曲可以和在线歌曲加入同一个队列。歌词优先读取同目录同名 LRC，也能读取内嵌歌词。封面支持内嵌图片、同名图片或同目录的 `cover`、`folder`、`front` 图片。
- **组合筛选**　在本地页面按 `/` 搜索，或点“筛选”限定文件夹、格式和标签。用“添加条件”组合歌手、流派、年份、路径、时长、码率、位深、播放次数等字段，选择全部满足或满足任意一项。例如选择 FLAC 和缺少封面，再添加“时长（秒）大于 180”，就能把这组条件保存为“待补封面的长曲”。
- **整理音乐**　直接对当前结果使用工具，或先跨页勾选歌曲。也可以从歌曲的“更多操作”进入。支持跨目录查重、逐字节核对和导出 CSV／JSON 清单。选定一个根目录后，还可编辑单曲或批量标签、导出 M3U8、匹配歌词、编辑单曲封面或批量添加封面。查重不会删除文件。
- **写入和恢复**　写入前先核对预览并确认授权。修改标签或替换封面前，会在授权目录下的 `LyricFinder-备份-…` 中按原相对路径备份并校验。中途停止后，已替换的文件需要从备份手动恢复。匹配歌词会跳过同名 LRC。返回曲库后会重新扫描，自动排除备份目录。
- **管理文件夹**　磁盘内容变动后，点“管理文件夹”重新扫描，未变动的歌曲会复用索引。权限失效时可重新授权。移除目录会清除相关索引、收藏和歌单中的对应条目，保留磁盘上的文件。

浏览器在当前站点的 IndexedDB 中保存目录句柄、元数据索引、收藏、播放记录、本地歌单和筛选方案。清除站点数据会移除这些记录。直接选择音频文件或在不支持持久目录授权的浏览器上导入时，歌曲仅在本次打开期间可用，不能写回原文件。

扫描、搜索本地曲库、播放本地歌曲、编辑标签、查重和导出均在设备上处理。主动使用在线匹配时，会把歌曲名（可能来自文件名）、歌手、专辑或输入的关键词发往搜索服务。音频文件和自选图片留在本机。

## 账号与隐私

同一个构建包可以用于本地应用和服务端。启动后端时设置环境变量 `LYRICFINDER_TARGET`，切换目标或更新凭证后重启后端即可。

| 部署目标 | 获取播放和下载音频地址时使用的账号 |
| --- | --- |
| `local` | 扫码后使用当前会话的个人账号。未登录或退出后匿名访问。忽略所有服务端曲库凭证，即使设置了 `NODE_ENV=production` |
| `server` | 使用 `NCM_COOKIE` 或 `NCM_COOKIE_FILE` 指定的曲库账号。缺少凭证时启动报错 |
| 未设置 | 优先使用已配置的服务端账号，其次使用当前个人账号，最后匿名访问 |

构建完成后，在仓库根目录用 PowerShell 启动本地应用。

```powershell
$env:LYRICFINDER_TARGET = 'local'
node build/src/index.js
```

开发时可以把最后一行换成 `pnpm dev`。也可以复制 [`.env.example`](.env.example) 为 `.env`，用 `node --env-file=.env build/src/index.js` 显式加载。只在后端配置这些变量。

| 功能 | 请求使用的账号 |
| --- | --- |
| 获取播放、下载音频地址 | 按上表选择账号 |
| 搜索、歌手、专辑、歌词、歌曲详情（包括下载时读取标签和封面）、首页精选、浏览歌单和曲目 | 当前用户或匿名访问 |
| 我的歌单、收藏、喜欢、每日推荐和最近播放 | 必须由用户扫码登录，服务端曲库账号不能代替用户 |

服务端曲库凭证按以下顺序读取。

1. 环境变量 `NCM_COOKIE` 中的完整 Cookie 字符串。
2. `NCM_COOKIE_FILE` 指定的纯文本文件。建议使用服务用户独占可读的绝对路径，例如 `/etc/lyricfinder/catalog.cookie`。显式指定的文件缺失或为空时启动失败。
3. 仅在未设置 `LYRICFINDER_TARGET` 时兼容旧配置。生产环境使用服务用户的 `~/.cookie`，开发环境使用进程工作目录下的 `cookies/cookie.txt`，通过工作区启动时即 `backEnd/cookies/cookie.txt`。

不要把凭证写入仓库、前端、`VITE_*` 或构建产物。配置服务端账号后，访客也能通过服务请求音频地址。只在有权使用的范围内部署，按需在 HTTPS 反向代理上设置访问控制、限流和日志脱敏。媒体权限和可用音质由网易云音乐决定。

个人账号在“账户”中扫码登录。浏览器只保存当前站点的 HttpOnly 会话标识，个人网易云凭证和资料保存在服务端进程内存中，最长 24 小时。二维码会话最长 3 分钟。退出、过期或重启会使个人会话失效。现阶段请用单进程运行，多实例需要先共享会话和临时文件存储。升级时会清理旧版浏览器里的 `cookie` 和 `profile`，用户需要重新扫码。

- “歌单”区分自建与收藏。新建默认私密，可选公开。可以重命名、删除、添加和移除曲目。删除歌单或移除歌曲前需要确认。内置歌单只读，红心用于喜欢或取消喜欢。
- 歌单每页 30 首。长歌单支持播放本页。桌面右键或手机点歌曲旁的“更多操作”，可选择下一首播放、添加到歌单或加入下载队列。
- 点击悬浮播放器的封面进入播放页。手机上默认显示歌词，在上半区左滑看专辑封面，右滑回到歌词，也可点顶部按钮切换。浏览器会记住上次选择。
- “工具 → 自动匹配歌词”需要支持 File System Access API 的桌面浏览器（如 Chrome 或 Edge）及 HTTPS 或 localhost。音频文件在浏览器本地解析，搜索时会发送标题（缺失时使用文件名）和歌手。请先核对候选再勾选写入，已有同名歌词会跳过。
- “工具 → 单曲添加封面”支持 MP3、FLAC、M4A、WAV、OGG 和 Opus（单曲最大 256 MB）。选取 JPG 或 PNG 图片（最大 8 MB），或手动搜索专辑后选取封面。浏览器在本地写入并校验，导出带有“(封面)”后缀的副本。只有在线搜索和选择专辑时才请求关键词、专辑资料和图片，音频与本地图片不上传。
- “工具 → 批量添加封面”使用与歌词工具相同的文件夹权限和上述音频格式。仅扫描当前目录，默认跳过已有封面的歌曲。按专辑名和专辑歌手（缺失时用歌曲歌手）分组搜索，只有唯一匹配才会预选。可以放大封面、手动更换匹配并按歌曲勾选。
- **批量写入会替换原文件。** 确认后，在所选目录的 `LyricFinder-备份-…` 子文件夹中备份全部勾选的原文件。逐字节校验通过后再逐首写入。任何一首备份失败，整批停止。写入阶段停止或失败时，已经替换的歌曲不会自动回滚。需要恢复时，从本次备份目录复制同名文件到原位置。
- 下载队列仅处理有下载权限的内容。选择目录时会跳过同名文件，取消目录选择即停止。没有目录选择 API 时使用浏览器下载。

## 构建和验证

| 命令 | 结果 |
| --- | --- |
| `pnpm build:web` | `frontEnd/static/` 静态页面，部署时需要同源 `/api` |
| `pnpm build:api` | `backEnd/dist/src/` 服务端 JavaScript，需保留已安装的运行时依赖 |
| `pnpm package:web` | `build/` 独立 Web 包，含前后端、生产依赖与许可证 |
| `pnpm check:web` | 离线验证包内依赖、补丁、首页和健康接口 |
| `pnpm typecheck`、`pnpm test` | 前后端类型检查及单元、接口测试 |
| `pnpm test:e2e` | 离线模拟上游的 Chromium 测试，首次运行前执行 `pnpm exec playwright install chromium` |

```sh
pnpm package:web
pnpm check:web
LYRICFINDER_TARGET=server NODE_ENV=production NCM_COOKIE_FILE=/etc/lyricfinder/catalog.cookie node build/src/index.js
```

生产包解压后在包目录中使用 `node src/index.js`。服务默认监听 `127.0.0.1:3030`，可用 `HOST`、`PORT` 修改。检查 `GET /api/health`。生产环境默认设置 Secure Cookie，建议通过 HTTPS 访问。仅本机 HTTP 调试可显式使用 `COOKIE_SECURE=false`。复制部署包时须保留依赖中的相对符号链接。

Linux 默认将程序部署到 `/opt/lyricfinder`，配置及凭证放在 `/etc/lyricfinder`。如需更改目录，请同步修改 GitHub Actions 仓库变量 `DEPLOY_PATH` 和 systemd 的工作目录与启动路径。使用 `/lf/` 子路径时，参照 [NGINX 示例](deploy/nginx-lf.conf) 改写登录 Cookie 的 Path，否则扫码轮询可能立即显示过期。

详细说明见 [HTTP 接口](backEnd/docs/command.md)、[架构与部署](backEnd/docs/framework.md) 和 [前端设计](frontEnd/README.md)。目前交付 Web 版，桌面端仍在选型。

## 致谢

浏览器内的封面写入使用 [TagLib-Wasm](https://github.com/CharlesWiltgen/TagLib-Wasm)，构建产物包含独立的 WebAssembly 文件和 `static/licenses/taglib-wasm/` 下的许可说明。服务端下载时使用 [node-taglib-sharp](https://github.com/benrr101/node-taglib-sharp) 写入标签。

LyricFinder 使用 [MFC-Creations/NeteaseCloudMusicApi](https://github.com/MFC-Creations/NeteaseCloudMusicApi) 的 [Node.js SDK](https://www.npmjs.com/package/@mf-creations/neteasecloudmusicapi) 接入扫码登录、搜索、歌单与歌词等功能。感谢该项目及其上游 [NeteaseCloudMusicApiEnhanced/api-enhanced](https://github.com/NeteaseCloudMusicApiEnhanced/api-enhanced)、[Binaryify/NeteaseCloudMusicApi](https://github.com/Binaryify/NeteaseCloudMusicApi) 的作者和贡献者。

后端通过 [netease.ts](backEnd/src/lib/netease.ts) 引入 SDK。首次调用 `xeapi` 时，SDK 生成设备 ID 并注册公钥。并发请求共用一次注册，成功后仅在当前进程内缓存，失败后下次请求重试。无需手动配置公钥。升级时请复核 [pnpm 补丁](patches) 对公钥初始化、Cookie 隔离、请求超时、错误日志和扫码轮询异常的处理，并运行 `pnpm package:web` 和 `pnpm check:web` 验证生产包。

播放接口 `POST /api/song/url` 的 `trial` 表示上游是否返回试听区间。`durationMs` 仅在上游提供有效播放时长时返回，单位为毫秒。歌曲详情中的曲目总长无法确认当前账号可播放的时长。

## 许可

项目代码采用 [MIT 许可证](License.txt)。音乐、歌词、图片等内容的权利归原权利人所有。
