# UTags 单条帖文标签扩展

基于 [UTags](https://github.com/utags/utags) `0.34.2`，为 **X (Twitter)**、**Threads**、**Tumblr**、**微博** 补齐单条帖文打标能力。扩展脚本把帖子链接和标题写到操作按钮上，让 UTags 可以把单条帖子存为书签。


| 文件                                                   | 当前版本       | 说明          |
| ---------------------------------------------------- | ---------- | ----------- |
| `🏷️ UTags - Add usertags to links-0.34.2.1.user.js` | `0.34.2.1` | 主脚本         |
| `utags-ext-x-tweet.user.js`                          | `0.1.2`    | X 推文        |
| `utags-ext-threads-post.user.js`                     | `0.1.2`    | Threads 帖文  |
| `utags-ext-tumblr-post.user.js`                      | `0.1`      | Tumblr 帖文   |
| `utags-ext-weibo-post.user.js`                       | `0.1.2`    | 微博帖文        |
| `utags-ext-post-cover.user.js`                       | `0.2`      | 封面（统一识别并写入） |
| `utags-ext-custom-rule-template.user.js`             | `0.1.0`    | 自定义规则模板（参考） |


原版 UTags 在这些站点上主要给**用户**打标。按官方自定义属性（`data-utags_link` 等）另写脚本本应可行，但会踩到主脚本限制：

1. 站点 `validate` 过严时（如 X），帖文 URL 会被拒并清理
2. 操作栏按钮常含 `svg` / 图标，默认媒体检查会判定无效

因此需要主脚本做最小放行，扩展脚本负责各站逻辑。下面按版本号记录每次新增的功能。

## 安装

1. 安装本仓库的 UTags 主脚本`0.34.2.1`
2. 安装对应站点的扩展
3. 若需要书签封面，再安装 `utags-ext-post-cover.user.js`
4. 刷新目标网站。

官方原版无上述放行，单独装扩展无效。

---



## 主脚本（`🏷️ UTags - Add usertags to links-0.34.2.1.user.js`）

`0.34.2` 是未改动上游原版。

### 0.34.2.1

未加入任何站点专用逻辑，原站点规则仍只打用户标。

- 有 `data-utags_link` 时跳过站点 `validate`，自定义规则在 X 等严格站点也能生效
- 有 `data-utags_link` + `data-utags_title` 时允许图标按钮，标签可以挂在含 svg 的按钮上
- 去掉 Greasy Fork 自动更新地址，避免被覆盖回官方版

---



## X 扩展（`utags-ext-x-tweet.user.js`）

须与本仓库主脚本 `0.34.2.1` 同用。官方原版无上述放行，单独装扩展无效。

### 0.1.2

- 曾写入 `data-utags_cover`（推文配图 / 视频封面 / 卡片图）；现已改为由 `post-cover` `0.2` 统一识别封面，本扩展只打标



### 0.1.1

- 标签从浏览量按钮改挂到**转帖（retweet / unretweet）**按钮
- 清理曾挂在浏览量上的旧标记



### 0.1

- 扫描 `article[data-testid="tweet"]`，解析 key：`https://x.com/{user}/status/{id}`
- 标签挂在浏览量按钮上
- 写入 `data-utags_title`（推文正文），收藏页可预览
- 清理曾挂在喜欢 / 分享 / 书签上的旧标记
- MutationObserver 适配时间线；注入悬停显示样式

---



## Threads 扩展（`utags-ext-threads-post.user.js`）



### 0.1.2

- 标签挂在 Repost 按钮（由 SVG `<title>` / aria-label 识别），卡片含 `data-pressable-container`
- 用户名统一小写；按卡片取主 permalink，忽略引用帖；避免挂到整行操作栏
- 标签向左偏移贴齐 Repost 图标
- 封面由 `post-cover` `0.2` 统一识别，本扩展只打标



### 0.1.1

- 标签从 Save 按钮改挂到 **Repost** 按钮
- 标签向左偏移贴齐 Repost 图标，避免压到右侧 Share
- 清理曾挂在 Save 等旧目标上的标记



### 0.1

- 支持 `threads.com`、`www.threads.com` 及旧域名 `threads.net`、`www.threads.net`
- 在帖子容器中识别 Save 按钮，并将 UTags 标签挂到该按钮
- 使用帖子 permalink 作为书签链接，使用帖子正文作为标题
- 提取标题时排除按钮、链接和时间等交互文本，因此 Translate 按钮不会写进标题
- 通过 MutationObserver 处理动态加载和更新的帖子

---



## Tumblr 扩展（`utags-ext-tumblr-post.user.js`）



### 0.1

- 支持 `tumblr.com` 及 `*.tumblr.com`
- 通过帖文 permalink 识别帖文，并将 UTags 标签挂到reblog按钮
- 使用帖文链接作为书签链接；有可识别的帖文正文时用正文作为标题
- 通过 MutationObserver 处理动态加载和更新的帖文
- 封面由 `post-cover` `0.2` 统一识别，本扩展只打标

---



## 微博扩展（`utags-ext-weibo-post.user.js`）



### 0.1.2

- 曾写入 `data-utags_cover`（帖文首图 / 转发图 / 视频封面）；现已改为由 `post-cover` `0.2` 统一识别封面，本扩展只打标



### 0.1

- 扫描微博卡片（`article.woo-panel-main` / `Feed_wrap` / 搜索页 `card-wrap` 等），解析 key：`https://weibo.com/{uid}/{bid}`
- 标签挂在评论按钮上，跟在「评论」或评论数之后
- 写入 `data-utags_title`（帖文正文），收藏页可预览；去掉「Translate content」等翻译模块文案
- 忽略时间戳 permalink，避免和评论图标重复出标
- 按版面排除主栏两侧的整列侧栏（含分组栏、个人主页导航、热搜等）
- 清理曾挂在赞 / 转发上的旧标记
- MutationObserver 适配时间线；注入悬停显示样式

---



## 封面扩展（`utags-ext-post-cover.user.js`）

和 X / Threads / Tumblr / 微博扩展一起装。站点扩展只负责打标；封面识别全部在本脚本。主脚本不用改。

### 0.2

- 各站封面提取集中到本脚本，不再依赖站点扩展写 `data-utags_cover`
- 打标时写入书签 `meta.coverImage`（已有封面默认不覆盖）
- 优先级：本条配图 / 视频封面 / 链接卡片图 →（微博）转发首图 → 发帖人头像
- 微博：
  - 优先 `ajax/statuses/show`（`layerid` / mblogid）；`mix_media` **只取第一项**（图用图，视频用封面）
  - 支持动图预览帧；失败再 DOM；再失败用人头像
  - **sinaimg 只存 `data:` 内联图，绝不存 HTTP**（防盗链）
  - 跳过 `h5.sinaimg.cn` VIP / 徽章
- webapp 卡片双击强制重提：
  - GM pending（微博会清 URL 标记）+ `#utags-refresh-cover` / `?utags_refresh_cover=1`
  - 同时写 GM `extension.utags.urlmap` 与 webapp `localStorage['utags-bookmarks']`
  - `__utagsApplyCoverRefresh` / `postMessage` 即时更新；封面回写只改封面字段，不动 tags
- `@match` 含各站点与 localhost / utags.link；缺桥接时 webapp 弹窗提示



### 0.1.1

- `@match` 增加 Threads、Tumblr



### 0.1

- 读取链接上的 `data-utags_cover` 并写入书签封面（旧流程，已被 `0.2` 取代）

---



## 许可

MIT