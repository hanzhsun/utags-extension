// ==UserScript==
// @name                 UTags Ext - X Tweet Tags
// @name:zh-CN           UTags 扩展 - X 单条推文标签
// @namespace            https://github.com/hanzhsun/utags-extension
// @homepageURL          https://github.com/hanzhsun/utags-extension#readme
// @supportURL           https://github.com/hanzhsun/utags-extension/issues
// @version              0.1.5
// @description          Enable UTags on individual X (Twitter) tweets via the repost button.
// @description:zh-CN    通过转帖按钮为 X (Twitter) 单条推文启用 UTags 标签。
// @icon                 data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%23ff6361' class='bi bi-tags-fill' viewBox='0 0 16 16'%3E %3Cpath d='M2 2a1 1 0 0 1 1-1h4.586a1 1 0 0 1 .707.293l7 7a1 1 0 0 1 0 1.414l-4.586 4.586a1 1 0 0 1-1.414 0l-7-7A1 1 0 0 1 2 6.586V2zm3.5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z'/%3E %3Cpath d='M1.293 7.793A1 1 0 0 1 1 7.086V2a1 1 0 0 0-1 1v4.586a1 1 0 0 0 .293.707l7 7a1 1 0 0 0 1.414 0l.043-.043-7.457-7.457z'/%3E %3C/svg%3E
// @author               hanzhsun
// @license              MIT
// @match                https://x.com/*
// @match                https://twitter.com/*
// @grant                GM.getValue
// @grant                GM.setValue
// @grant                GM_getValue
// @grant                GM_setValue
// @noframes
// @run-at               document-idle
// ==/UserScript==
//
// Requires a UTags main script that:
// 1) skips site validate when data-utags_link is set
// 2) allows icon/svg targets when data-utags_link + data-utags_title are set
//
// Supports both X UIs:
// - Legacy: article[data-testid="tweet"] + [data-testid="retweet|unretweet"]
// - New XDS: plain article + [data-engagement-action="retweet"]
//
;(() => {
  'use strict'

  const STORE_KEY = 'extension.utags.urlmap'
  const STATUS_PATH_RE = /^\/([A-Za-z0-9_]+)\/status\/(\d+)/
  const PRE = ':not(#a):not(#b):not(#c) '
  const TITLE_SKIP_CLOSEST =
    '[data-testid="User-Name"], [data-testid="UserAvatar-Container-unknown"], [data-post-avatar], .x-middot-group, [role="group"], [data-engagement-action], time'

  function injectStyle() {
    if (document.getElementById('utags-ext-x-tweet-style')) return
    const style = document.createElement('style')
    style.id = 'utags-ext-x-tweet-style'
    style.textContent = `
${PRE}[data-utags_type="post"][data-utags_link] {
  width: max-content !important;
  flex: 0 0 auto !important;
  position: relative;
  z-index: 2;
}
${PRE}[data-utags_type="post"][data-utags_link]+.utags_ul_0,
${PRE}[data-utags_type="post"][data-utags_link]+.utags_ul_1 {
  object-position: 200% 50%;
  --utags-notag-ul-disply: var(--utags-notag-ul-disply-5);
  --utags-notag-ul-height: var(--utags-notag-ul-height-5);
  --utags-notag-ul-position: var(--utags-notag-ul-position-5);
  --utags-notag-ul-top: var(--utags-notag-ul-top-5);
  --utags-notag-captain-tag-top: -6px;
  --utags-notag-captain-tag-left: -20px;
  --utags-captain-tag-background-color: var(--utags-captain-tag-background-color-overlap);
  transform: translate(-8px, -4px);
  z-index: 30 !important;
}
${PRE}article[data-testid="tweet"]:hover [data-utags_type="post"][data-utags_link]+.utags_ul .utags_captain_tag,
${PRE}article:has([data-engagement-action="retweet"]):hover [data-utags_type="post"][data-utags_link]+.utags_ul .utags_captain_tag,
${PRE}[data-utags_type="post"][data-utags_link]:hover+.utags_ul .utags_captain_tag {
  opacity: 100%;
  width: calc(var(--utags-captain-tag-size) + 8px) !important;
  height: calc(var(--utags-captain-tag-size) + 8px) !important;
  padding: 5px 4px 4px 5px !important;
  transition: all 0s .1s !important;
  z-index: 30 !important;
}
`
    document.documentElement.append(style)
  }

  function getCanonicalTweetUrl(href) {
    try {
      const url = new URL(href, location.origin)
      const host = url.hostname.replace(/^www\./, '')
      if (host && host !== 'x.com' && host !== 'twitter.com') return null
      const match = url.pathname.match(STATUS_PATH_RE)
      return match ? 'https://x.com/' + match[1] + '/status/' + match[2] : null
    } catch {
      return null
    }
  }

  function isInsideNestedArticle(el, article) {
    const nested = el.closest('article')
    return Boolean(nested && nested !== article)
  }

  function getTweetArticles() {
    const legacy = document.querySelectorAll('article[data-testid="tweet"]')
    if (legacy.length) return legacy
    return [...document.querySelectorAll('article')].filter((article) => {
      const parent = article.parentElement
      return parent && !parent.closest('article')
    })
  }

  function findRepostButton(article) {
    return (
      article.querySelector('[data-engagement-action="retweet"] button') ||
      article.querySelector('[data-engagement-action="retweet"]') ||
      article.querySelector('[data-testid="retweet"], [data-testid="unretweet"]')
    )
  }

  // Legacy: time permalink. New XDS: data-href wrapper / sibling <a> / in-article links.
  // Focal status post has no wrapper → fall back to location.
  function getTweetKey(article) {
    const wrap = article.closest('[data-href*="/status/"]')
    if (wrap) {
      const key = getCanonicalTweetUrl(wrap.getAttribute('data-href') || '')
      if (key) return key
    }

    const parent = article.parentElement
    if (parent) {
      for (const child of parent.children) {
        if (child === article || child.nodeType !== 1) continue
        const key = getCanonicalTweetUrl(child.getAttribute('href') || '')
        if (key) return key
      }
    }

    let fallback = ''
    for (const link of article.querySelectorAll('a[href*="/status/"]')) {
      if (isInsideNestedArticle(link, article)) continue
      const key = getCanonicalTweetUrl(link.getAttribute('href') || '')
      if (!key) continue
      if (link.querySelector('time')) return key
      if (!fallback) fallback = key
    }
    if (fallback) return fallback

    if (findRepostButton(article) && !wrap) {
      return getCanonicalTweetUrl(location.pathname)
    }
    return null
  }

  function normalizeTitle(text) {
    const title = String(text || '')
      .replace(/\s+/g, ' ')
      .trim()
    if (!title) return ''
    return title.length > 120 ? title.slice(0, 117) + '...' : title
  }

  function isFallbackTitle(title) {
    return !title || title === 'Tweet' || /^Tweet \d+$/.test(title)
  }

  function titleFromStatusPage(key) {
    if (!key || !location.pathname.includes('/status/')) return ''
    if (getCanonicalTweetUrl(location.pathname) !== key) return ''
    // `user on X: "tweet text" / X`
    const match = document.title.match(/\son X:\s*"([\s\S]+)"\s*\/\s*X\s*$/i)
    return match ? normalizeTitle(match[1]) : ''
  }

  function looksLikeHandleOrMeta(text) {
    if (!text) return true
    if (text.length < 2) return true
    if (/^@\w+$/i.test(text)) return true
    if (/^\d+(\.\d+)?[KMB万万亿]?$/.test(text)) return true
    if (/^(Repost|Quote|Reply|Like|Views?|分享|转发|回复|喜欢|查看)$/i.test(text)) {
      return true
    }
    return false
  }

  function isTitleCandidate(node, article) {
    if (isInsideNestedArticle(node, article)) return false
    if (node.closest(TITLE_SKIP_CLOSEST)) return false
    if (node.closest('a[href*="/status/"]') && node.closest('time')) return false
    return true
  }

  function getTweetTitle(article, key) {
    const selectors = [
      '[data-testid="tweetText"]',
      'div[dir="auto"].whitespace-pre-wrap',
      'div[lang].whitespace-pre-wrap',
      'div.whitespace-pre-wrap.letterforms-chirp',
      'div[dir="auto"][lang]',
      'div[dir="auto"]',
      'span[dir="auto"]',
    ]
    let best = ''
    for (const selector of selectors) {
      for (const node of article.querySelectorAll(selector)) {
        if (!isTitleCandidate(node, article)) continue
        const title = normalizeTitle(node.textContent || '')
        if (!title || looksLikeHandleOrMeta(title)) continue
        if (title.length > best.length) best = title
      }
      if (best && best.length >= 12) return best
    }
    if (best) return best

    const fromPage = titleFromStatusPage(key)
    if (fromPage) return fromPage

    const match = key.match(/\/status\/(\d+)/)
    return match ? 'Tweet ' + match[1] : 'Tweet'
  }

  async function gmGet(key) {
    if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') {
      return GM.getValue(key)
    }
    if (typeof GM_getValue === 'function') return GM_getValue(key)
    return undefined
  }

  async function gmSet(key, value) {
    if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') {
      return GM.setValue(key, value)
    }
    if (typeof GM_setValue === 'function') return GM_setValue(key, value)
  }

  function parseStore(value) {
    let current = value
    for (let i = 0; i < 2 && typeof current === 'string'; i++) {
      try {
        current = JSON.parse(current)
      } catch {
        return null
      }
    }
    if (!current || typeof current !== 'object' || !current.data) return null
    return current
  }

  const titleUpgradeInFlight = new Set()
  // Upgrade bookmark title only when still on Tweet {id} fallback.
  // Re-read before write so we do not clobber concurrent tag saves.
  async function upgradeStoredTitle(key, title) {
    if (!key || isFallbackTitle(title) || titleUpgradeInFlight.has(key)) return
    titleUpgradeInFlight.add(key)
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const raw = await gmGet(STORE_KEY)
        const store = parseStore(raw)
        if (!store || !store.data) return
        const entry = store.data[key]
        if (!entry || typeof entry !== 'object') return
        if (!entry.meta || typeof entry.meta !== 'object') entry.meta = {}
        if (!store.meta || typeof store.meta !== 'object') store.meta = {}

        const currentTitle = String(entry.meta.title || '')
        if (!isFallbackTitle(currentTitle)) return
        if (currentTitle === title) return

        const baseUpdated = Number(store.meta.updated) || 0
        const tagsSnapshot = JSON.stringify(entry.tags || [])

        const rawLatest = await gmGet(STORE_KEY)
        const latest = parseStore(rawLatest)
        if (!latest || !latest.data) return
        if ((Number(latest.meta && latest.meta.updated) || 0) !== baseUpdated) {
          continue
        }

        const latestEntry = latest.data[key]
        if (!latestEntry || typeof latestEntry !== 'object') return
        if (!latestEntry.meta || typeof latestEntry.meta !== 'object') {
          latestEntry.meta = {}
        }
        if (!latest.meta || typeof latest.meta !== 'object') latest.meta = {}
        if (JSON.stringify(latestEntry.tags || []) !== tagsSnapshot) continue

        const latestTitle = String(latestEntry.meta.title || '')
        if (!isFallbackTitle(latestTitle)) return

        latestEntry.meta.title = title
        latestEntry.meta.updated2 = Date.now()
        latest.meta.updated = Date.now()
        await gmSet(STORE_KEY, JSON.stringify(latest))
        return
      }
    } catch (error) {
      console.warn('[utags-ext-x-tweet] upgradeStoredTitle failed', error)
    } finally {
      titleUpgradeInFlight.delete(key)
    }
  }

  function clearDataset(el) {
    delete el.dataset.utags_link
    delete el.dataset.utags_title
    delete el.dataset.utags_type
  }

  function clearStaleMarkers(article, keep) {
    for (const old of article.querySelectorAll('[data-utags_link]')) {
      if (old === keep) continue
      clearDataset(old)
    }
  }

  function setPostData(button, key, title) {
    const prevTitle = button.dataset.utags_title || ''
    const prevKey = button.dataset.utags_link || ''
    // Body text often mounts after the engagement bar. If we first wrote the
    // "Tweet {id}" fallback, UTags may have already cached that into
    // data-utags_meta. Force a rematch so saveBookmark gets the real title.
    const shouldRematch =
      prevKey === key &&
      isFallbackTitle(prevTitle) &&
      !isFallbackTitle(title)

    if (shouldRematch) {
      clearDataset(button)
      void upgradeStoredTitle(key, title)
    }

    if (button.dataset.utags_link !== key) button.dataset.utags_link = key
    if (button.dataset.utags_title !== title) {
      button.dataset.utags_title = title
    }
    if (button.dataset.utags_type !== 'post') {
      button.dataset.utags_type = 'post'
    }
  }

  function processTweets() {
    for (const article of getTweetArticles()) {
      const key = getTweetKey(article)
      if (!key) continue

      const repostButton = findRepostButton(article)
      clearStaleMarkers(article, repostButton)
      if (!repostButton) continue

      setPostData(repostButton, key, getTweetTitle(article, key))
    }
  }

  injectStyle()
  processTweets()

  let timer = 0
  const observer = new MutationObserver(() => {
    if (timer) return
    timer = window.setTimeout(() => {
      timer = 0
      processTweets()
    }, 500)
  })
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
  })
})()
