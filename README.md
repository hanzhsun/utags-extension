# UTags 单条帖文标签扩展

基于 [UTags](https://github.com/utags/utags) `0.34.2`，为 **X (Twitter)**、**Threads**、**Tumblr**、**微博** 补齐单条帖文打标能力。扩展脚本把帖子链接和标题写到操作按钮上，让 UTags 可以把单条帖子存为书签。


| 文件                                                   | 当前版本       | 说明                         |
| ---------------------------------------------------- | ---------- | -------------------------- |
| `🏷️ UTags - Add usertags to links-0.34.2.1.user.js` | `0.34.2.1` | 主脚本，相对上游 `0.34.2` 的放行      |
| `utags-ext-x-tweet.user.js`                          | `0.1.5`    | X 推文扩展                     |
| `utags-ext-threads-post.user.js`                     | `0.1.4`    | Threads 帖文                 |
| `utags-ext-tumblr-post.user.js`                      | `0.1`      | Tumblr 帖文                  |
| `utags-ext-weibo-post.user.js`                       | `0.1.5`    | 微博帖文（仅打标）                  |
| `utags-ext-post-cover.user.js`                       | `0.3.2`    | 帖文封面（X / Threads / Tumblr） |
| `utags-ext-bookmark-guard.user.js`                   | `0.1.1`    | 书签防抹（同步硬删 / 过期覆盖）          |
| `utags-ext-purge-cover.user.js`                      | `0.1.0`    | 一次性清理微博封面                  |
| `utags-ext-custom-rule-template.user.js`             | `0.1.0`    | 自定义规则模板（参考）                |


原版 UTags 在这些站点上主要给**用户**打标。按官方自定义属性（`data-utags_link` 等）另写脚本本应可行，但会踩到主脚本限制：

1. 站点 `validate` 过严时（如 X），帖文 URL 会被拒并清理
2. 操作栏按钮常含 `svg` / 图标，默认媒体检查会判定无效

因此需要主脚本做最小放行，扩展脚本负责各站逻辑。下面按版本号记录每次新增的功能。

## 安装

1. 安装本仓库的 UTags 主脚本 `0.34.2.1`
2. 安装对应站点的扩展
3. 若需要书签封面，再安装 `utags-ext-post-cover.user.js`（**不含微博**）
4. Threads / 微博 / 书签「先出现再消失」且 **已删除里也没有**：再装 `utags-ext-bookmark-guard.user.js`（站点页 + utags.link）
5. 刷新目标网站与 utags.link

官方原版无上述放行，单独装扩展无效。

### Threads / 微博书签消失（已删除里也没有）

这不是 `._DELETED_` 软删，而是同步合并里的 **硬删**（`localDeletions` 直接 `delete` 掉 URL）：刚打的帖只在本地、时间戳又不被当成「上次同步之后的新改动」时，会被当成远端已删而抹掉。Merge Strategy 设置管不了这条路径；**不改主脚本**。

处理：安装 `utags-ext-bookmark-guard.user.js`（**微博 / Threads / X / Tumblr 站点 + utags.link** 都要生效）。它会快照刚打的帖文书签，一旦被硬抹就写回并刷新 `updated`，让后续同步当成有效新改动。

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

须与本仓库主脚本 `0.34.2.1` 同用。原版无上述放行，单独装扩展无效。

### 0.1.5

- 正文候选再加强（`div/span[dir=auto]` 等），排除用户名 / 操作栏 / 嵌套引用，减少过早落到 `Tweet {id}`
- 从 fallback 升到真标题时，除 rematch DOM 外，写回 GM 书签 `meta.title`（不改 tags），utags.link 列表标题跟着更新

### 0.1.4

- 修复书签标题变成 `Tweet {id}`：新版 X 正文常晚于 Repost 栏出现，先前把兜底标题写进了 UTags `meta`；正文到位后强制 rematch，把真实推文写入 `data-utags_title`
- 正文选择器补强：`div[lang].whitespace-pre-wrap` / `letterforms-chirp` 等；详情页可从 `document.title` 回退

### 0.1.3

- 兼容 X 新版网页（XDS）：帖子不再有 `data-testid`，改认普通 `article` + `[data-engagement-action="retweet"]`
- 推文 key 优先从时间线卡片的 `data-href` / 隐藏 status 链接解析；详情页焦点帖无 wrapper 时回退到当前 URL
- 正文改认 `div[dir="auto"].whitespace-pre-wrap`；旧版 `testid` 仍保留兜底
- 标签更靠近 Repost（挂点按内容收缩，位置微调）
- `post-cover` 封面识别不再依赖旧 `testid`



### 0.1.2

- 曾写入 `data-utags_cover`（推文配图 / 视频封面 / 卡片图）；现封面由 `post-cover` 统一识别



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

utags.link 书签「出现又消失」靠 `bookmark-guard`，与挂点无关。

### 0.1.4

- 挂点固定为 **Repost**（与 X 同策略）；清理曾挂在时间 permalink / 旧操作按钮上的标记
- 去掉改挂时间、轻推重挂等试验逻辑



### 0.1.3（已弃用）

- 改挂时间 permalink、指望「时间节点不重绘就能保住标」——只谈 DOM，解释不了 utags.link 列表被硬抹
- `data-utags_link` 重挂同样无效。书签消失应使用 `bookmark-guard`



### 0.1.2

- 标签挂在 Repost 按钮（SVG `<title>` / aria-label）；卡片含 `data-pressable-container`
- 用户名统一小写；按卡片取主 permalink，忽略引用帖
- 标签向左偏移贴齐 Repost；封面由 `post-cover` 统一识别



### 0.1.1

- 标签从 Save 改挂到 Repost；清理旧标记



### 0.1

- 支持 `threads.com` / `threads.net`；最初挂在 Save；permalink 作书签键、正文作标题

---



## Tumblr 扩展（`utags-ext-tumblr-post.user.js`）



### 0.1

- 支持 `tumblr.com` 及 `*.tumblr.com`
- 通过帖文 permalink 识别帖文，并将 UTags 标签挂到 reblog 按钮
- 使用帖文链接作为书签链接；有可识别的帖文正文时用正文作为标题
- 通过 MutationObserver 处理动态加载和更新的帖文
- 封面由 `post-cover` 统一识别

---



## 微博扩展（`utags-ext-weibo-post.user.js`）



### 0.1.5

- **回滚** 0.1.4 对 GM `urlmap` 的全页轻推（会干扰同步，导致 utags.link 无新书签）
- 改为：打标框 `.utags_prompt` 关闭后，只按刚打标的 key 轻推单帖 `data-utags_link`，缓解偶发原帖不即时显示；不读不写 GM



### 0.1.4

- （已回滚）曾监听 GM `urlmap` 全页轻推重匹配



### 0.1.3

- 避免把含信息流卡片的父节点标成 `data-utags_exclude`（侧栏排除过宽时会误伤主栏）；已误标的会清掉
- 评论目标若是无效锚点（`href` 空 / `#` / 非 http(s)），改挂到内部「评论」文案节点，避免 UTags `preValidate` 拒掉导致前端能见、书签不落盘
- 同一卡片支持多段 toolbar；卡片嵌套去重改为双向包含判断
- `href` 变化、滚动、前进/后退时重新扫描



### 0.1.2

- 曾写入 `data-utags_cover`（帖文首图 / 转发图 / 视频封面）；现本扩展只打标，**不写封面**（微博封面见下方 post-cover 说明）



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

和 X / Threads / Tumblr 扩展一起装。站点扩展只负责打标；封面识别在本脚本。

### 不支持微博封面

**微博封面不支持。** `post-cover` 仅为 **X / Threads / Tumblr** 提取并写入 `meta.coverImage`（HTTP/HTTPS）。

微博 CDN（`sinaimg.cn`）有防盗链，内联成 `data:` 又会撑爆 GM / 扩展同步，因此：

- 不再从微博提取封面
- 不写入 webapp `localStorage`，也不写入 GM `extension.utags.urlmap`
- 微博书签可正常打标；卡片封面位回退为网站图标
- webapp 双击重提对微博无效
- **主脚本不用改。** 若库里已有旧微博 / `data:` / `sinaimg` 封面，临时安装 `utags-ext-purge-cover.user.js` 跑一次，清理完禁用或删除即可



### 0.3.2

- 兼容 X 新版网页：帖文根节点 / 引用帖 / 强制重提不再只认 `article[data-testid="tweet"]`
- 封面回退到普通 `img` / `video`，头像认 `[data-post-avatar]` 与 `profile_images`



### 0.3.1

- `persistCover` 写入前再读、只合并封面；冲突重试；**不再** BroadcastChannel 整库快照（避免封面写入冲掉刚保存的 tags）
- webapp 封面回写同样先再读再写



### 0.3

- 移除全部微博封面逻辑（API / DOM / `data:` 内联 / `@match` weibo）
- 仅保留 X / Threads / Tumblr 的 HTTP(S) 封面
- webapp 强制重提桥接保留（GM pending / result / `__utagsApplyCoverRefresh`）



### 0.2.1

- （已废弃）曾尝试 `data:` 封面只写 webapp、不进 GM



### 0.2

- 各站封面提取集中到本脚本，不再依赖站点扩展写 `data-utags_cover`
- 打标时写入书签 `meta.coverImage`（已有封面默认不覆盖）
- 优先级：本条配图 / 视频封面 / 链接卡片图 → 发帖人头像
- webapp 卡片双击强制重提（GM pending + URL 标记 + 即时回写）



### 0.1.1

- `@match` 增加 Threads、Tumblr



### 0.1

- 读取链接上的 `data-utags_cover` 并写入书签封面（旧流程，已被 `0.2+` 取代）

---



## 书签防抹（`utags-ext-bookmark-guard.user.js`）

**不改主脚本。** 针对「站点页标签还在，utags.link 先出现再消失、已删除也没有」（Threads / 微博等）。

### 0.1.1

- 支持微博帖 URL（`weibo.com/{uid}/{bid}`、`/detail/{mid}`、`/status/...`）及微博 `@match`
- 症状说明覆盖 Threads / 微博

### 0.1

- 快照帖文 URL（Threads `/post/`、X `/status/`、Tumblr post）
- GM / webapp 被硬删时写回并刷新 `updated`
- 写回 webapp 后派发 `updateBookmarksStore`；钩住 `localStorage.setItem` 防止同步再盖掉
- GM ↔ webapp 对账；约每分钟刷新受保护帖时间戳

---



## 清理脚本（`utags-ext-purge-cover.user.js`）



### 0.1.0

- 一次性从 GM `extension.utags.urlmap` 与 webapp `localStorage` 删除微博 / `data:` / `sinaimg` 封面
- 跑完后请禁用或删除本脚本

---



## 许可

MIT