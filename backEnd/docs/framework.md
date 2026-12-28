# 运行架构与部署

Web 客户端通过同源 HTTP 调用 Fastify。Vue Router 使用 hash 路由，无需在反向代理中重写前端路由。前端单独部署时须把同源的 `/api/` 代理到服务端，保留 Cookie 和 Set-Cookie，不缓存响应。

## 代码边界

- `backEnd/src/app.ts` 组装应用，`index.ts` 负责进程、监听和退出。测试直接调用 Fastify 的 inject。
- 路由通过 TypeBox 校验 JSON。`session.ts` 区分曲库凭证、二维码和个人会话，浏览器标识限定在 `/api`，启用 HttpOnly 和 SameSite=Strict。会话不持久化。
- 个人歌单写操作先在服务端取详情并核对归属和类型。禁止用站点账号代替个人登录。网易云 SDK 的错误可能同时携带凭证和请求正文，只向前端发送经过处理的状态和提示。
- SDK 固定版本。pnpm 补丁移除完整错误响应日志，限制请求时长，阻止 SDK 为匿名请求自动注入全局凭证，并修复二维码轮询异常分支。升级时需要复核补丁、扫码状态以及歌单响应结构，再运行测试和 `pnpm check:web`。
- 下载由服务端查元数据和授权地址，临时文件保存在系统临时目录，准备任务最多并发 8 个。领取完成、到期或正常关闭时清理。确保临时目录容量足够，进程被强制终止时由系统清理遗留的临时目录。
- 共享数据结构在 `shared/contracts.d.ts`。播放队列、歌词解析和本地文件处理在前端，浏览器不会上传整个音频文件用于匹配。

## 部署

从仓库根目录运行 `pnpm package:web` 和 `pnpm check:web`。生成的 build 目录可以独立运行。部署目标由后端在启动时读取，切换时无需重新构建。

- 本地应用设置 `LYRICFINDER_TARGET=local`。不读取共享曲库凭证，按请求使用当前会话的扫码登录凭证，未登录时匿名访问。
- Linux 服务在 systemd 服务环境中设置 `LYRICFINDER_TARGET=server`、`NODE_ENV=production` 和 `NCM_COOKIE_FILE=/etc/lyricfinder/catalog.cookie`。也可直接注入 `NCM_COOKIE`。缺少凭证或目标无效会导致启动失败。
- 未设置部署目标的旧服务继续按原有顺序读取凭证。使用旧文件的服务迁移到 `server` 时，需显式设置 `NCM_COOKIE_FILE`。详见[账号与隐私](../../README.md#账号与隐私)。

### Linux 目录与权限

1. 创建无交互登录权限的系统用户与组 `lyricfinder`。将 `/opt/lyricfinder` 的所有者设为 SSH 部署用户，组设为 `lyricfinder`，权限设为 `2750`。在其下预建 `.incoming`，同一所有者和组，权限为 `2700`。目录的 setgid 位让新版本文件继承服务组，部署用户需要具备非交互重启该服务的权限。
2. 在 `/opt/lyricfinder/runtime/node` 安装可执行的 Node.js 24，确保服务用户可执行。服务器还需 Bash、systemd、rsync、tar、sha256sum 和 curl。运行时独立于个人用户的 nvm 目录。
3. 将 [服务环境模板](../../deploy/service.env.example) 放到 `/etc/lyricfinder/service.env`，所有者 root，权限 `0600`。目录及 `catalog.cookie` 使用 `root:lyricfinder`，权限分别为 `0750` 和 `0640`。将 [服务单元](../../deploy/lyricfinder.service) 放在 `/etc/systemd/system/`，运行 `systemctl daemon-reload` 和 `systemctl enable lyricfinder`。
4. 将 [NGINX 配置片段](../../deploy/nginx-lf.conf) 放入对应 HTTPS 站点的 server 块，先运行 `nginx -t` 再重载。子路径代理需要同时改写请求路径和响应中的 Cookie 路径。以 `/lf/` 为例，后端的 `Path=/api` 在浏览器中应为 `Path=/lf/api`，对临时登录、个人会话和退出时的清除操作都生效。挂载在站点根目录时保留 `Path=/api`。

### GitHub Actions

PR 和 main 推送都执行验证，只有 main 推送通过验证后才部署。需要仓库密钥 `SSH_HOST`、`SSH_USER`、`SSH_KEY`，可选密钥 `SSH_PORT` 和仓库变量 `HEALTH_PORT`（默认 3030）。

工作流和脚本默认使用 `/opt/lyricfinder`。其他路径通过仓库 **Variables** 中的 `DEPLOY_PATH` 指定，旧版同名 Secret 不再参与部署。路径必须为绝对路径，不含空格、尾斜杠或 Shell 展开符。同步调整 systemd 的 `WorkingDirectory` 和 `ExecStart`。部署用户的远程 Shell 需使用 Bash。工作流用 rsync 将压缩包上传到该目录下的 `.incoming`，再由 SSH 从本次构建产物执行部署脚本。脚本核对 systemd 的实际工作目录和压缩包的 SHA-256。目录不匹配、文件缺失或校验失败时，保留原服务运行。

校验通过后，脚本替换 src、static、node_modules、package.json 和 License.txt。启动入口保留 src/index.js。重启后检查本机 /api/health 返回的 JSON，失败时尝试还原原文件并重启。进程重启会丢失当前登录态。健康接口只验证本地应用启动，不能验证上游登录和媒体权限。运行 `bash scripts/test-deploy-web.sh` 可在临时目录模拟部署和回滚，无需连接服务器。

## 桌面端选型（讨论稿）

| 维度 | Electron | Tauri 2 |
| --- | --- | --- |
| 复用现有代码 | 可直接复用 Node SDK、标签写入和 Chromium 界面 | 可复用 Vue 界面，Node 服务需打包为 sidecar 或逐步迁移 |
| 文件操作 | Chromium 一致性好，可通过主进程和窄 IPC 接口访问用户选定目录 | 通过文件系统插件和 capabilities 限制目录，需验证各系统 WebView |
| 分发与维护 | 安装包较大，需跟进 Chromium 和 Node 安全更新 | 壳通常更小，加入 Node sidecar 后应重新测量体积和启动时间 |
| 登录 | 主进程管理个人凭证，渲染进程只获得必要信息 | Rust 或受限 sidecar 管理凭证，WebView 只使用应用命令 |

当前以复用和跨平台一致性为先时建议先评估 Electron。若更在意包体积和系统集成，先做 Tauri 文件权限与扫码可行性验证再定。桌面版应由本机用户自行扫码，凭证按系统用户隔离，需要持久化时交给系统凭证库。禁止把 Web 服务端账号随安装包分发。仓库尚未引入任何桌面壳或依赖。
