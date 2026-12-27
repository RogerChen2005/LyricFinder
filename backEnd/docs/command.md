# HTTP 接口

除健康检查和会话恢复外，全部接口均使用 POST 和 `Content-Type: application/json`，无参数时发送 `{}`。所有路径均以 `/api` 开头。请求体上限 64 KiB，多余字段和错误类型会被拒绝。ID 为正的安全整数，offset 为从 0 开始的整数。类型见 [shared/contracts.d.ts](../../shared/contracts.d.ts)。

| 路径 | 参数与行为 |
| --- | --- |
| GET /health | 返回 `{"ok":true}`，无需联网 |
| GET /auth/session | 返回可空的 profile 和 serverConfigured。后者只表示已配置曲库凭证 |
| /auth/qr | 返回二维码图片，向当前浏览器写入短期标识 |
| /auth/qr/check | 浏览器携带同一站点的 Cookie 轮询。800 过期，801 等待扫码，802 已扫码，803 成功并建立新会话 |
| /auth/user、/auth/logout | 刷新个人资料、清除当前会话 |
| /discover、/discover/daily、/discover/recent | 首页、每日推荐、最近播放 |
| /search | 综合搜索。key 为 1 至 200 字符的关键词，可选 offset |
| /search/song、/search/artist、/search/album、/search/list | 分类搜索，参数同上，每页 30 条 |
| /artist/info、/artist/album、/album | 传 id，歌手专辑支持 offset |
| /song/detail、/song/lyric、/song/url | 传 id，播放地址可选 level。歌词以 JSON 返回，在浏览器生成 LRC |
| /playlist | 获取当前用户创建、收藏的歌单 |
| /playlist/detail、/playlist/song | 传 id，后者支持 offset，每页 30 首 |
| /playlist/create | name 为 1 至 40 字符的名称。privacy 默认 10（私密），0 为公开 |
| /playlist/rename、/playlist/delete | 传 id，重命名还需 name。仅允许操作本人的非内置歌单 |
| /playlist/track | 传 id、songId 和 op，op 为 add 或 remove |
| /playlist/subscribe | 传 id 和布尔值 subscribed |
| /likes、/likes/set | 查询喜欢的歌曲 ID，或传 id 和布尔值 liked 更新状态 |
| /download/music | 传 `{"query":{"id":1},"options":{"mode":0,"level":"exhigh"}}`。成功返回 filename 和 fileId。mode 为 0 时歌手在前，1 时歌名在前 |
| /file | 仅传 fileId。文件仅能领取一次，5 分钟后失效。登录时创建的文件绑定对应用户 |

接口不接受客户端提交的账号 UID、上游 Cookie、媒体地址或本地路径。API 不缓存响应。失败时返回 HTTP 状态和 `{ "message": "..." }`。400 表示参数错误，401 需要登录，403 表示无权限或请求来源不允许，409 表示内容冲突，429 表示请求过多。上游请求失败可能返回 502。
