# 酷狗概念版 · YesPlayMusic 插件

给 YesPlayMusic 3.x 用的酷狗概念版音源插件：搜索、专辑、歌手、歌单、排行榜、每日推荐、
我的歌单、歌词、播放。

## 安装

- **本地文件夹**：设置 → 插件 → 安装插件 → 选择本目录（含 `plugin.json` 的那个文件夹）。
- **zip**：把本目录压成 zip，在同一个入口粘贴/选择 zip。
- 也可以直接放到 `%APPDATA%\YesPlayMusic\plugins\kugou\`，然后重启客户端。

装好后点左下角头像（或右键）切换音乐来源到「酷狗概念版」。
首页的每日推荐卡片与「我喜欢的音乐」并列展示；「发现」页通过插件 `browse.tabs` 切换排行榜和我的歌单。

## 登录

插件页点「登录」→ 插件直接向 `login-user.kugou.com` 申请二维码，由宿主渲染成图片 →
用**酷狗概念版 App** 扫码并确认 → 轮询拿到 token 后自动保存。

> 不走应用内置浏览器：`EmbeddedBrowserWebView.dll` 打开酷狗登录页会让客户端崩溃（0xc0000005）。

**关键参数**：申请二维码时必须用 `appid=3116`（概念版）。用 `appid=1001`（网页登录通道）
签出来的是网页端 token，取播放地址时会被网关判为 `20017/20018`（文案写"登录信息过期"，
实际是 appid 对不上）。

## 功能与接口

| 页面 | 接口 |
|---|---|
| 首页 | 每日推荐卡片（与我喜欢并列）+ 我的歌单预览（最多 6 个，可查看全部）+ 排行榜 + 热门歌单 |
| 每日推荐 | `POST gateway.kugou.com/everydayrec.service/v3/everyday_song_recommend`（概念版签名；按 `multipage` / `song_list_size` 补齐歌曲） |
| 我的歌单 | `POST gateway.kugou.com/cloudlist.service/v8/get_all_list` |
| 歌单歌曲 | `POST gateway.kugou.com/cloudlist.service/v4/get_list_all_file` |
| 搜索 / 专辑 / 歌手 / 歌单 / 榜单 | `mobiles.kugou.com/api/v3/...`（移动端公开接口，无需签名） |
| 播放地址 | `gateway.kugou.com/v5/url` + `x-router: trackercdn.kugou.com`（appid 3116 / pid 411） |
| 歌词 | `krcs.kugou.com/search` → `lyrics.kugou.com/download` |

三类签名（`sign.js`）：

- **android**：`md5(salt + 排序 k=v + body + salt)`，概念版 salt 对应 appid 3116
- **web**：`md5(webSalt + 排序 k=v + webSalt)`，登录接口用
- **playback key**：`md5(hash + keySalt + appid + mid + userid)`

曲目 id 里打包了 `hash.320hash.sqhash.album_audio_id`，播放时按音质设置从高到低取第一个可用的。

> 音频直链必须**保持接口返回的 `http://`**：`fs*.tx.kugou.com` 这类 CDN 的证书与主机名不匹配，
> 改写成 https 会让播放器 TLS 校验失败（`CERTIFICATE_VERIFY_FAILED: Hostname mismatch`）。

## 已知限制

- 未登录只能播免费曲目；会员曲目依账号权限决定，插件不做绕过。
- 概念版的私人 FM、云盘、评论尚未接入。
- 排行榜编号与歌单编号共用一个数字空间，打开榜单时插件会自动按榜单取歌。
- 接口是逆向的移动端公开接口，酷狗调整后可能失效。

## 发布与自动更新

```sh
node scripts/release.mjs                                # 版本 +1，打包到 dist/
node scripts/release.mjs --minor                        # 升次版本
node scripts/release.mjs --repo https://github.com/<you>/ypm-plugin-kugou
```

带 `--repo` 会写入 `plugin.json` 的 `repository` 字段 —— YesPlayMusic 只对「从 GitHub 安装」或
「清单声明了 GitHub 仓库」的插件提供自动更新。之后把 `dist/*.zip` 上传到对应的 Release，
在设置 → 插件里打开自动更新即可。

## 开发

```sh
node test/run-node.mjs             # 搜索/专辑/歌手/歌单/首页/歌词/播放（模拟 host、免登录）
node test/run-node.mjs login       # 只测二维码申请与轮询
node test/live-account.mjs home    # 用客户端里的登录态测每日推荐/我的歌单/首页
node test/live-account.mjs playlist c:2
node test/live-session.mjs <hash>  # 用登录态直接试取播放地址
```

`test/run-node.mjs` 用模拟的 `host`（storage / crypto / setting / signInPrompt）在 Node 里直接跑插件逻辑，
不用每次都进客户端点。
