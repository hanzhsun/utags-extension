# UTags 单条帖文标签扩展

基于 [UTags](https://github.com/utags/utags) `0.34.2`，为 **X (Twitter)**、**Threads**、**Tumblr**、**微博** 补齐单条帖文打标能力。扩展脚本把帖子链接和标题写到操作按钮上，让 UTags 可以把单条帖子存为书签。


| 文件                                                   | 当前版本       | 说明                         |
| ---------------------------------------------------- | ---------- | -------------------------- |
| `🏷️ UTags - Add usertags to links-0.34.2.1.user.js` | `0.34.2.1` | 主脚本，相对上游 `0.34.2` 的放行      |
| `utags-ext-x-tweet.user.js`                          | `0.1.2`    | X 推文扩展                     |
| `utags-ext-threads-post.user.js`                     | `0.1.3`    | Threads 帖文                 |
| `utags-ext-tumblr-post.user.js`                      | `0.1`      | Tumblr 帖文                  |
| `utags-ext-weibo-post.user.js`                       | `0.1.3`    | 微博帖文（仅打标）                  |
| `utags-ext-post-cover.user.js`                       | `0.3`      | 帖文封面（X / Threads / Tumblr） |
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
4. 刷新目标网站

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

须与本仓库主脚本 `0.34.2.1` 同用。原版无上述放行，单独装扩展无效。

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



### 0.1.3

- 标签改挂到时间 permalink `<a>`（稳定 http(s) 链接），不再挂在会频繁重绘的 Repost `div[role=button]`
- 标签显示在时间右侧（`1h` 后面），不落到下一行
- 清理曾挂在 Repost / 操作按钮上的旧标记，避免同一帖重复出标
- 修复 SVG `<title>` 大小写识别；SPA 滚动 / 前进后退时重新扫描



### 0.1.2

- 标签挂在 Repost 按钮（由 SVG `<title>` / aria-label 识别），卡片含 `data-pressable-container`
- 用户名统一小写；按卡片取主 permalink，忽略引用帖；避免挂到整行操作栏
- 标签向左偏移贴齐 Repost 图标
- 封面由 `post-cover` 统一识别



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
- 通过帖文 permalink 识别帖文，并将 UTags 标签挂到 reblog 按钮
- 使用帖文链接作为书签链接；有可识别的帖文正文时用正文作为标题
- 通过 MutationObserver 处理动态加载和更新的帖文
- 封面由 `post-cover` 统一识别

---



## 微博扩展（`utags-ext-weibo-post.user.js`）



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



## 清理脚本（`utags-ext-purge-cover.user.js`）



### 0.1.0

- 一次性从 GM `extension.utags.urlmap` 与 webapp `localStorage` 删除微博 / `data:` / `sinaimg` 封面
- 跑完后请禁用或删除本脚本

---



## 许可

MIT