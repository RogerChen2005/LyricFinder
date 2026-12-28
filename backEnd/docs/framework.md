# 运行架构与部署

Web 客户端通过同源 HTTP 调用 Fastify。Vue Router 使用 hash 路由，无需在反向代理中重写前端路由。前端单独部署时须把同源的 `/api/` 代理到服务端，保留 Cookie 和 Set-Cookie，不缓存响应。

## 代码边界

- `backEnd/src/app.ts` 组装应用，`index.ts` 负责进程、监听和退出。测试直接调用 Fastify 的 inject。
- 路由通过 TypeBox 校验 JSON。`session.ts` 区分曲库凭证、二维码和个人会话，浏览器标识限定在 `/api`，启用 HttpOnly 和 SameSite=Strict。会话不持久化。
- 个人歌单写操作先在服务端取详情并核对归属和类型。禁止用站点账号代替个人登录。网易云 SDK 的错误可能同时携带凭证和请求正文，只向前端发送经过处理的状态和提示。
- SDK 固定版本，pnpm 补丁移除输出完整错误响应的日志并限制请求时长。升级时需要复核补丁、扫码状态以及歌单响应结构，再运行测试和 `pnpm check:web`。
- 下载由服务端查元数据和授权地址，临时文件保存在系统临时目录，准备任务最多并发 8 个。领取完成、到期或正常关闭时清理。确保临时目录容量足够，进程被强制终止时由系统清理遗留的临时目录。
- 共享数据结构在 `shared/contracts.d.ts`。播放队列、歌词解析和本地文件处理在前端，浏览器不会上传整个音频文件用于匹配。

## 部署

从仓库根目录运行 `pnpm package:web` 和 `pnpm check:web`。生成的 build 目录可以独立运行。部署目标由后端在启动时读取，切换时无需重新构建。

- 本地应用设置 `LYRICFINDER_TARGET=local`。不读取共享曲库凭证，按请求使用当前会话的扫码登录凭证，未登录时匿名访问。
- Linux 服务在 systemd 服务环境中设置 `LYRICFINDER_TARGET=server`、`NODE_ENV=production` 和 `NCM_COOKIE_FILE=/etc/lyricfinder/catalog.cookie`。也可直接注入 `NCM_COOKIE`。缺少凭证或目标无效会导致启动失败。
- 未设置部署目标的旧服务继续按原有顺序读取凭证。使用旧文件的服务迁移到 `server` 时，需显式设置 `NCM_COOKIE_FILE`。详见[账号与隐私](../../README.md#账号与隐私)。

GitHub Actions 在 PR 和 main 推送时验证，只有 main 推送在验证通过后进入部署。工作流需要 SSH_HOST、SSH_USER、SSH_KEY、DEPLOY_PATH 等仓库密钥，可选 SSH_PORT 和仓库变量 HEALTH_PORT。服务器需有 Node.js 24、rsync、tar、curl 及名为 lyricfinder 的 systemd 服务。部署用户需有写入目标目录及非交互重启该服务的权限。

将 `DEPLOY_PATH` 设为 `systemctl show --property=WorkingDirectory --value lyricfinder.service` 返回的绝对路径。部署用户的远程 Shell 需使用 Bash。工作流用 rsync 将压缩包上传到该目录下的 `.incoming`，再由 SSH 从本次构建产物执行部署脚本。脚本从 systemd 读取实际工作目录，核对压缩包的 SHA-256。目录不可用、文件缺失或校验失败时，保留原服务运行。

校验通过后，脚本替换 src、static、node_modules、package.json 和 License.txt。启动入口保留 src/index.js。重启后检查本机 /api/health 返回的 JSON，失败时尝试还原原文件并重启。进程重启会丢失当前登录态。健康接口只验证本地应用启动，不能验证上游登录和媒体权限。运行 `bash scripts/test-deploy-web.sh` 可在临时目录模拟部署和回滚，无需连接服务器。

## 桌面端选型（讨论稿）

| 维度 | Electron | Tauri 2 |
| --- | --- | --- |
| 复用现有代码 | 可直接复用 Node SDK、标签写入和 Chromium 界面 | 可复用 Vue 界面，Node 服务需打包为 sidecar 或逐步迁移 |
| 文件操作 | Chromium 一致性好，可通过主进程和窄 IPC 接口访问用户选定目录 | 通过文件系统插件和 capabilities 限制目录，需验证各系统 WebView |
| 分发与维护 | 安装包较大，需跟进 Chromium 和 Node 安全更新 | 壳通常更小，加入 Node sidecar 后应重新测量体积和启动时间 |
| 登录 | 主进程管理个人凭证，渲染进程只获得必要信息 | Rust 或受限 sidecar 管理凭证，WebView 只使用应用命令 |

当前以复用和跨平台一致性为先时建议先评估 Electron。若更在意包体积和系统集成，先做 Tauri 文件权限与扫码可行性验证再定。桌面版应由本机用户自行扫码，凭证按系统用户隔离，需要持久化时交给系统凭证库。禁止把 Web 服务端账号随安装包分发。仓库尚未引入任何桌面壳或依赖。
