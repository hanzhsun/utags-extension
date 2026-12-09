// ==UserScript==
// @name                 UTags Ext - Post Cover
// @name:zh-CN           UTags 扩展 - 帖文封面
// @namespace            https://github.com/hanzhsun/utags-extension
// @homepageURL          https://github.com/hanzhsun/utags-extension#readme
// @supportURL           https://github.com/hanzhsun/utags-extension/issues
// @version              0.3.2
// @description          Detect post media (or author avatar) on X / Threads / Tumblr and write HTTP(S) cover URLs into the bookmark. Weibo covers are not supported.
// @description:zh-CN    在 X / Threads / Tumblr 打标时识别帖文配图并写入 HTTP(S) 书签封面。不支持微博封面。
// @icon                 data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' fill='%23ff6361' class='bi bi-tags-fill' viewBox='0 0 16 16'%3E %3Cpath d='M2 2a1 1 0 0 1 1-1h4.586a1 1 0 0 1 .707.293l7 7a1 1 0 0 1 0 1.414l-4.586 4.586a1 1 0 0 1-1.414 0l-7-7A1 1 0 0 1 2 6.586V2zm3.5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3z'/%3E %3Cpath d='M1.293 7.793A1 1 0 0 1 1 7.086V2a1 1 0 0 0-1 1v4.586a1 1 0 0 0 .293.707l7 7a1 1 0 0 0 1.414 0l.043-.043-7.457-7.457z'/%3E %3C/svg%3E
// @author               hanzhsun
// @license              MIT
// @match                https://x.com/*
// @match                https://twitter.com/*
// @match                https://threads.com/*
// @match                https://www.threads.com/*
// @match                https://threads.net/*
// @match                https://www.threads.net/*
// @match                https://tumblr.com/*
// @match                https://www.tumblr.com/*
// @match                https://*.tumblr.com/*
// @match                http://127.0.0.1:*/*
// @match                http://localhost:*/*
// @match                https://utags.link/*
// @match                https://*.utags.link/*
// @grant                GM.getValue
// @grant                GM.setValue
// @grant                GM.addValueChangeListener
// @grant                GM_getValue
// @grant                GM_setValue
// @grant                GM_addValueChangeListener
// @grant                unsafeWindow
// @noframes
// @run-at               document-start
// ==/UserScript==
//
// Site scripts only mark posts (data-utags_link / title / type). This script
// finds the post card, picks a cover image, and writes it into the tag
// button's data-utags_meta before UTags saves the bookmark.
//
// Priority: post media -> author avatar. Weibo covers are not supported.
// A cover already stored on the bookmark is left in place, unless the page
// was opened with #utags-refresh-cover / ?utags_refresh_cover=1 (webapp force).
// Force results are written to GM key utags.cover.refresh.result; the same
// script on the webapp origin relays that value into window.postMessage.
//
;(() => {
  'use strict'

  const STORE_KEY = 'extension.utags.urlmap'
  const RESULT_KEY = 'utags.cover.refresh.result'
  const PENDING_KEY = 'utags.cover.refresh.pending'
  const WEBAPP_BOOKMARKS_KEY = 'utags-bookmarks'
  const REFRESH_HASH = 'utags-refresh-cover'
  const REFRESH_QUERY = 'utags_refresh_cover'
  const REFRESH_SOURCE = 'utags-ext-post-cover'
  const REFRESH_TYPE = 'utags-cover-refreshed'
  const CAPTAIN_SELECTOR = '.utags_captain_tag,.utags_captain_tag2'
  const THREADS_CARD =
    'article, [role="article"], [data-pressable-container="true"]'
  const TUMBLR_CARD =
    'article, [data-testid="post"], [data-testid*="post"], [role="article"]'

  // Latch before SPA routers strip hash/query. Also accept a GM pending task
  // written from the webapp origin when URL flags are lost.
  const FORCE_HREF_AT_START = String(location.href || '')

  // key -> cover URL. Empty string means the bookmark was seen with no cover.
  const storedCovers = new Map()
  const persistedForceKeys = new Set()
  let persistInFlight = false
  let forceFinished = false
  let forceRetryTimer = 0
  let FORCE_REFRESH = false
  let FORCE_PAGE_KEY = ''

  function detectForceRefresh(href) {
    try {
      const url = new URL(href, location.href)
      const hash = (url.hash || '').replace(/^#/, '')
      if (hash === REFRESH_HASH || hash.split(/[&/]/).includes(REFRESH_HASH)) {
        return true
      }
      return url.searchParams.get(REFRESH_QUERY) === '1'
    } catch {
      return (
        String(href).includes(REFRESH_HASH) ||
        String(href).includes(REFRESH_QUERY + '=1')
      )
    }
  }

  function pageBookmarkKey(href) {
    try {
      const url = new URL(href || location.href)
      url.hash = ''
      url.searchParams.delete(REFRESH_QUERY)
      return url.href
    } catch {
      return String(href || location.href).split('#')[0]
    }
  }

  FORCE_REFRESH = detectForceRefresh(FORCE_HREF_AT_START)
  FORCE_PAGE_KEY = FORCE_REFRESH ? pageBookmarkKey(FORCE_HREF_AT_START) : ''

  function normalizeBookmarkKey(key) {
    if (!key) return ''
    try {
      const url = new URL(key)
      url.hash = ''
      url.search = ''
      url.username = ''
      url.password = ''
      url.hostname = url.hostname.replace(/^www\./, '').toLowerCase()
      if (url.hostname === 'threads.net') url.hostname = 'threads.com'
      if (url.hostname === 'twitter.com') url.hostname = 'x.com'
      return url.href.replace(/\/$/, '')
    } catch {
      return String(key).split('#')[0].replace(/\/$/, '')
    }
  }

  function extractPostId(key) {
    const text = String(key || '')
    const x = text.match(/\/status(?:es)?\/(\d+)/i)
    if (x) return 'x:' + x[1]
    // Threads alphanumeric shortcode
    const threads = text.match(/\/@[^/]+\/post\/([A-Za-z0-9_-]+)/i)
    if (threads) return 'threads:' + threads[1]
    // Tumblr numeric
    const tumblr = text.match(/\/post\/(\d+)/i)
    if (tumblr) return 'tumblr:' + tumblr[1]
    return ''
  }

  function keysLooselyMatch(a, b) {
    const na = normalizeBookmarkKey(a)
    const nb = normalizeBookmarkKey(b)
    if (!na || !nb) return false
    if (na === nb) return true
    try {
      const ua = new URL(na)
      const ub = new URL(nb)
      const pathA = ua.pathname.replace(/\/$/, '')
      const pathB = ub.pathname.replace(/\/$/, '')
      if (pathA && pathA === pathB) return true
      // Threads: same post id even if username casing/host differs
      const postA = pathA.match(/\/@[^/]+\/post\/([^/]+)/i)
      const postB = pathB.match(/\/@[^/]+\/post\/([^/]+)/i)
      if (postA && postB && postA[1].toLowerCase() === postB[1].toLowerCase()) {
        return true
      }
    } catch {
      // ignore
    }
    const idA = extractPostId(na)
    const idB = extractPostId(nb)
    return Boolean(idA && idB && idA === idB)
  }

  function isForceRefreshMode() {
    return FORCE_REFRESH && !forceFinished
  }

  function shouldForceKey(key) {
    if (!isForceRefreshMode()) return false
    if (!FORCE_PAGE_KEY) return true
    return keysLooselyMatch(key, FORCE_PAGE_KEY)
  }

  function clearRefreshMarker() {
    try {
      const url = new URL(location.href)
      let changed = false
      if ((url.hash || '').includes(REFRESH_HASH)) {
        url.hash = ''
        changed = true
      }
      if (url.searchParams.has(REFRESH_QUERY)) {
        url.searchParams.delete(REFRESH_QUERY)
        changed = true
      }
      if (changed) {
        history.replaceState(null, '', url.pathname + url.search + url.hash)
      }
    } catch {
      // ignore
    }
  }

  function buildRefreshPayload(key, cover, extraKeys) {
    const hrefs = []
    const push = (value) => {
      if (!value || hrefs.includes(value)) return
      hrefs.push(value)
    }
    push(key)
    push(FORCE_PAGE_KEY || pageBookmarkKey())
    if (Array.isArray(extraKeys)) {
      for (const item of extraKeys) push(item)
    }
    return {
      source: REFRESH_SOURCE,
      type: REFRESH_TYPE,
      href: hrefs[0] || key,
      pageHref: FORCE_PAGE_KEY || pageBookmarkKey(),
      hrefs,
      coverImage: cover,
      at: Date.now(),
    }
  }

  function notifyOpener(payload) {
    const targets = []
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow.opener) {
        targets.push(unsafeWindow.opener)
      }
    } catch {
      // ignore
    }
    try {
      if (window.opener) targets.push(window.opener)
    } catch {
      // ignore
    }
    for (const target of targets) {
      try {
        if (target && !target.closed) target.postMessage(payload, '*')
      } catch {
        // ignore COOP / cross-origin opener blocks
      }
    }
  }

  async function gmGet(key) {
    if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') {
      return GM.getValue(key)
    }
    if (typeof GM_getValue === 'function') {
      return GM_getValue(key)
    }
    return undefined
  }

  async function gmSet(key, value) {
    if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') {
      return GM.setValue(key, value)
    }
    if (typeof GM_setValue === 'function') {
      return GM_setValue(key, value)
    }
  }

  function gmAddValueChangeListener(key, callback) {
    if (
      typeof GM !== 'undefined' &&
      typeof GM.addValueChangeListener === 'function'
    ) {
      return GM.addValueChangeListener(key, callback)
    }
    if (typeof GM_addValueChangeListener === 'function') {
      return GM_addValueChangeListener(key, callback)
    }
    return null
  }

  function isWebappHost() {
    const host = location.hostname.replace(/^www\./, '').toLowerCase()
    return (
      host === '127.0.0.1' ||
      host === 'localhost' ||
      host === 'utags.link' ||
      host.endsWith('.utags.link')
    )
  }

  function parseRefreshPayload(raw) {
    let current = raw
    if (typeof current === 'string') {
      try {
        current = JSON.parse(current)
      } catch {
        return null
      }
    }
    if (
      !current ||
      typeof current !== 'object' ||
      current.source !== REFRESH_SOURCE ||
      current.type !== REFRESH_TYPE ||
      typeof current.coverImage !== 'string' ||
      !current.coverImage
    ) {
      return null
    }
    return current
  }

  function getPageLocalStorage() {
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow.localStorage) {
        return unsafeWindow.localStorage
      }
    } catch {
      // ignore
    }
    try {
      return localStorage
    } catch {
      return null
    }
  }

  function resolveWebappBookmarkKey(store, key) {
    if (!store || !store.data || !key) return ''
    if (store.data[key]) return key
    const normalized = normalizeBookmarkKey(key)
    const postId = extractPostId(key)
    for (const candidate of Object.keys(store.data)) {
      if (normalizeBookmarkKey(candidate) === normalized) return candidate
      if (keysLooselyMatch(candidate, key)) return candidate
      if (postId && extractPostId(candidate) === postId) return candidate
    }
    return ''
  }

  // This is the key step the frontend refresh needs: write coverImage into
  // the same localStorage key the webapp reads (`utags-bookmarks`).
  // Re-read immediately before write so a concurrent sync add is not wiped.
  function patchWebappBookmarksLocalStorage(payload) {
    const storage = getPageLocalStorage()
    if (!storage) return false
    const candidates = []
    const pushCandidate = (value) => {
      if (!value || candidates.includes(value)) return
      candidates.push(value)
    }
    pushCandidate(payload.href)
    pushCandidate(payload.pageHref)
    if (Array.isArray(payload.hrefs)) {
      for (const item of payload.hrefs) pushCandidate(item)
    }

    const readStore = () => {
      const raw = storage.getItem(WEBAPP_BOOKMARKS_KEY)
      if (!raw) return null
      try {
        const store = JSON.parse(raw)
        if (!store || typeof store !== 'object' || !store.data) return null
        return store
      } catch {
        return null
      }
    }

    const base = readStore()
    if (!base) return false
    let key = ''
    for (const candidate of candidates) {
      key = resolveWebappBookmarkKey(base, candidate)
      if (key) break
    }
    if (!key) {
      console.warn(
        '[utags-ext-post-cover] no matching bookmark in utags-bookmarks for',
        candidates
      )
      return false
    }

    const latest = readStore()
    if (!latest) return false
    const latestKey = resolveWebappBookmarkKey(latest, key) || key
    const entry = latest.data[latestKey]
    if (!entry || typeof entry !== 'object') return false
    if (!entry.meta || typeof entry.meta !== 'object') entry.meta = {}
    // Cover-only; leave tags untouched.
    entry.meta.coverImage = payload.coverImage
    delete entry.meta.coverRefreshAt
    entry.meta.updated2 = Date.now()
    if (!latest.meta || typeof latest.meta !== 'object') latest.meta = {}
    latest.meta.updated = Date.now()
    storage.setItem(WEBAPP_BOOKMARKS_KEY, JSON.stringify(latest))
    console.info(
      '[utags-ext-post-cover] wrote coverImage into localStorage',
      latestKey,
      String(payload.coverImage).slice(0, 80)
    )
    return true
  }

  function notifyWebappPage(payload) {
    const pageWindow =
      typeof unsafeWindow !== 'undefined' ? unsafeWindow : window

    // Preferred: direct callback installed by the webapp (survives TM sandbox).
    try {
      const apply = pageWindow.__utagsApplyCoverRefresh
      if (typeof apply === 'function') {
        apply(payload)
        return true
      }
    } catch {
      // ignore
    }

    let notified = false
    try {
      pageWindow.postMessage(payload, '*')
      notified = true
    } catch {
      // ignore
    }

    try {
      pageWindow.dispatchEvent(
        new CustomEvent('utags-cover-refreshed', { detail: payload })
      )
      notified = true
    } catch {
      // ignore
    }

    return notified
  }

  function deliverRefreshToPage(raw) {
    const payload = parseRefreshPayload(raw)
    if (!payload) return false
    // Prefer in-memory apply first so concurrent tag edits in the Svelte store
    // are preserved; only fall back to raw localStorage patch if needed.
    const notified = notifyWebappPage(payload)
    if (notified) return true
    return patchWebappBookmarksLocalStorage(payload)
  }

  async function queueCoverRefreshPending(href) {
    if (!href) return false
    const payload = {
      source: REFRESH_SOURCE,
      type: 'utags-cover-refresh-pending',
      href: String(href),
      at: Date.now(),
    }
    try {
      await gmSet(PENDING_KEY, JSON.stringify(payload))
      console.info('[utags-ext-post-cover] queued pending cover refresh', href)
      return true
    } catch (error) {
      console.warn('[utags-ext-post-cover] queue pending failed', error)
      return false
    }
  }

  async function startWebappBridge() {
    let lastRaw = ''
    const mark = (raw) => {
      lastRaw =
        typeof raw === 'string' ? raw : raw == null ? '' : JSON.stringify(raw)
    }
    const pump = async () => {
      try {
        const raw = await gmGet(RESULT_KEY)
        const serialized =
          typeof raw === 'string' ? raw : raw == null ? '' : JSON.stringify(raw)
        if (!serialized || serialized === lastRaw) return
        if (deliverRefreshToPage(raw)) mark(raw)
      } catch (error) {
        console.warn('[utags-ext-post-cover] webapp bridge failed', error)
      }
    }

    // Webapp calls this before opening the post tab when URL flags may be lost.
    const pageWindow =
      typeof unsafeWindow !== 'undefined' ? unsafeWindow : window
    pageWindow.__utagsQueueCoverRefresh = (href) =>
      queueCoverRefreshPending(href)

    await pump()
    gmAddValueChangeListener(RESULT_KEY, (_name, _oldVal, newVal) => {
      if (deliverRefreshToPage(newVal)) mark(newVal)
    })
    window.setInterval(() => {
      void pump()
    }, 800)
  }

  async function activatePendingForceRefresh() {
    try {
      const raw = await gmGet(PENDING_KEY)
      let pending = raw
      if (typeof pending === 'string') {
        try {
          pending = JSON.parse(pending)
        } catch {
          return false
        }
      }
      if (
        !pending ||
        typeof pending !== 'object' ||
        typeof pending.href !== 'string' ||
        !pending.href
      ) {
        return false
      }
      const age = Date.now() - (Number(pending.at) || 0)
      if (age < 0 || age > 5 * 60 * 1000) return false
      const current = pageBookmarkKey()
      const pendingId = extractPostId(pending.href)
      const currentId = extractPostId(current)
      const startId = extractPostId(FORCE_HREF_AT_START)
      const matched =
        keysLooselyMatch(pending.href, current) ||
        keysLooselyMatch(pending.href, FORCE_HREF_AT_START) ||
        Boolean(pendingId && (pendingId === currentId || pendingId === startId))
      if (!matched) {
        console.info(
          '[utags-ext-post-cover] pending not for this page',
          pending.href,
          current
        )
        return false
      }
      FORCE_REFRESH = true
      FORCE_PAGE_KEY = pageBookmarkKey(pending.href) || current
      console.info(
        '[utags-ext-post-cover] activated pending force refresh',
        FORCE_PAGE_KEY
      )
      try {
        await gmSet(PENDING_KEY, '')
      } catch {
        // ignore
      }
      return true
    } catch (error) {
      console.warn('[utags-ext-post-cover] pending force refresh failed', error)
      return false
    }
  }

  function currentSite() {
    if (isWebappHost()) return 'webapp'
    const host = location.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'x.com' || host === 'twitter.com') return 'x'
    if (host === 'threads.com' || host === 'threads.net') return 'threads'
    if (host === 'tumblr.com' || host.endsWith('.tumblr.com')) return 'tumblr'
    return ''
  }

  const SITE = currentSite()
  if (SITE === 'webapp') {
    void startWebappBridge()
  }

  function isHttpUrl(url) {
    try {
      const parsed = new URL(url)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }

  function absoluteHttpUrl(src) {
    if (!src) return ''
    const trimmed = String(src).trim()
    if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) {
      return ''
    }
    try {
      const url = new URL(trimmed, location.href)
      if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
      return url.href
    } catch {
      return ''
    }
  }

  function rawImageUrl(el) {
    if (el.tagName === 'VIDEO') {
      return el.getAttribute('poster') || el.getAttribute('data-poster') || ''
    }
    const lazy =
      el.getAttribute('data-src') ||
      el.getAttribute('data-original') ||
      el.getAttribute('data-big-photo')
    if (lazy) return lazy
    const srcset = el.getAttribute('srcset') || ''
    if (srcset) {
      const last = srcset
        .split(',')
        .map((part) => part.trim().split(/\s+/)[0])
        .filter(Boolean)
        .pop()
      if (last) return last
    }
    const src = el.getAttribute('src') || ''
    if (src && !src.startsWith('blob:') && !src.startsWith('data:')) return src
    const current = el.currentSrc || ''
    if (current && !current.startsWith('blob:') && !current.startsWith('data:')) {
      return current
    }
    return ''
  }

  function isTinyImage(el, min) {
    if (el.tagName === 'VIDEO') return false
    const width = el.naturalWidth || Number(el.getAttribute('width')) || 0
    const height = el.naturalHeight || Number(el.getAttribute('height')) || 0
    return width > 0 && height > 0 && width < min && height < min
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
    if (!current || typeof current !== 'object' || !current.data) {
      return null
    }
    return current
  }

  function rememberStore(key, value) {
    if (key !== STORE_KEY) return
    const store = parseStore(value)
    if (!store) return
    for (const [url, entry] of Object.entries(store.data)) {
      const cover = entry && entry.meta && entry.meta.coverImage
      storedCovers.set(url, typeof cover === 'string' ? cover.trim() : '')
    }
  }

  function resolveStoreKey(store, key) {
    if (!store || !store.data) return ''
    if (store.data[key]) return key
    const normalized = normalizeBookmarkKey(key)
    const postId = extractPostId(key)
    for (const candidate of Object.keys(store.data)) {
      if (normalizeBookmarkKey(candidate) === normalized) return candidate
      if (keysLooselyMatch(candidate, key)) return candidate
      if (postId && extractPostId(candidate) === postId) return candidate
    }
    return ''
  }
  // Cover-only write: never rewrite tags. HTTP(S) covers only.
  // Must not clobber concurrent saveBookmark() writes (tag edits). Always
  // re-read immediately before write and merge cover onto THAT snapshot.
  // Do NOT BroadcastChannel the full store — a stale snapshot makes UTags
  // replace its in-memory cache and tags vanish without reload.
  async function persistCover(key, cover) {
    if (!cover) return false
    if (typeof cover !== 'string' || !/^https?:/i.test(cover)) {
      console.warn(
        '[utags-ext-post-cover] refuse non-HTTP cover',
        String(cover).slice(0, 80)
      )
      return false
    }
    if (persistInFlight) return false
    persistInFlight = true
    try {
      for (let attempt = 0; attempt < 5; attempt++) {
        const raw = await gmGet(STORE_KEY)
        const store = parseStore(raw)
        if (!store || !store.data) return false
        const storeKey = resolveStoreKey(store, key)
        if (!storeKey) return false
        const entry = store.data[storeKey]
        if (!entry || typeof entry !== 'object') return false
        if (!entry.meta || typeof entry.meta !== 'object') entry.meta = {}
        if (!store.meta || typeof store.meta !== 'object') store.meta = {}

        if (entry.meta.coverImage === cover) {
          storedCovers.set(storeKey, cover)
          storedCovers.set(key, cover)
          persistedForceKeys.add(key)
          persistedForceKeys.add(storeKey)
          return true
        }

        const baseUpdated = Number(store.meta.updated) || 0
        const tagsSnapshot = JSON.stringify(entry.tags || [])

        // Re-read right before mutate+write so we merge onto the newest store.
        const rawLatest = await gmGet(STORE_KEY)
        const latest = parseStore(rawLatest)
        if (!latest || !latest.data) return false
        if ((Number(latest.meta && latest.meta.updated) || 0) !== baseUpdated) {
          continue
        }

        const latestKey = resolveStoreKey(latest, key) || storeKey
        const latestEntry = latest.data[latestKey]
        if (!latestEntry || typeof latestEntry !== 'object') return false
        if (!latestEntry.meta || typeof latestEntry.meta !== 'object') {
          latestEntry.meta = {}
        }
        if (!latest.meta || typeof latest.meta !== 'object') latest.meta = {}

        // saveBookmark landed between the two reads — retry on that version.
        if (JSON.stringify(latestEntry.tags || []) !== tagsSnapshot) {
          continue
        }
        if (latestEntry.meta.coverImage === cover) {
          storedCovers.set(latestKey, cover)
          storedCovers.set(key, cover)
          persistedForceKeys.add(key)
          persistedForceKeys.add(latestKey)
          return true
        }

        latestEntry.meta.coverImage = cover
        delete latestEntry.meta.coverRefreshAt
        latestEntry.meta.updated2 = Date.now()
        latest.meta.updated = Date.now()

        const next = JSON.stringify(latest)
        await gmSet(STORE_KEY, next)

        const verifyRaw = await gmGet(STORE_KEY)
        const verify = parseStore(verifyRaw)
        const vEntry =
          verify && verify.data ? verify.data[latestKey] : null
        if (
          !vEntry ||
          typeof vEntry !== 'object' ||
          !vEntry.meta ||
          vEntry.meta.coverImage !== cover
        ) {
          continue
        }

        // Tags diverged after our write — cover may sit on a clobbered
        // snapshot; retry so cover lands on the tags-keeping version.
        if (JSON.stringify(vEntry.tags || []) !== tagsSnapshot) {
          continue
        }

        storedCovers.set(latestKey, cover)
        storedCovers.set(key, cover)
        persistedForceKeys.add(key)
        persistedForceKeys.add(latestKey)
        return true
      }
      console.warn('[utags-ext-post-cover] persistCover gave up after retries', key)
      return false
    } catch (error) {
      console.warn('[utags-ext-post-cover] persistCover failed', error)
      return false
    } finally {
      persistInFlight = false
    }
  }

  async function publishRefreshResult(key, cover, extraKeys) {
    const payload = buildRefreshPayload(key, cover, extraKeys)
    try {
      await gmSet(RESULT_KEY, JSON.stringify(payload))
    } catch (error) {
      console.warn('[utags-ext-post-cover] publishRefreshResult failed', error)
    }
    notifyOpener(payload)
    return payload
  }
  async function finishForceRefresh(key, cover, extraKeys) {
    if (forceFinished || persistedForceKeys.has(key)) return
    forceFinished = true
    persistedForceKeys.add(key)
    const safeCover =
      typeof cover === 'string' && /^https?:/i.test(cover) ? cover : ''
    if (!safeCover) {
      console.warn(
        '[utags-ext-post-cover] finishForceRefresh aborted; no HTTP cover',
        key
      )
      clearRefreshMarker()
      if (forceRetryTimer) {
        clearInterval(forceRetryTimer)
        forceRetryTimer = 0
      }
      return
    }
    const publishKeys = []
    const pushKey = (value) => {
      if (!value || publishKeys.includes(value)) return
      publishKeys.push(value)
    }
    pushKey(key)
    pushKey(FORCE_PAGE_KEY)
    if (Array.isArray(extraKeys)) {
      for (const item of extraKeys) pushKey(item)
    }
    console.info(
      '[utags-ext-post-cover] finishForceRefresh',
      key,
      String(safeCover).slice(0, 64)
    )
    await publishRefreshResult(key, safeCover, publishKeys)
    for (const publishKey of publishKeys) {
      await persistCover(publishKey, safeCover)
    }
    clearRefreshMarker()
    if (forceRetryTimer) {
      clearInterval(forceRetryTimer)
      forceRetryTimer = 0
    }
  }

  function findMarkedElement(captain) {
    const ul = captain.closest('.utags_ul, [class*="utags_ul"]')
    const previous = ul && ul.previousElementSibling
    if (previous && previous.getAttribute('data-utags_link')) {
      return previous
    }
    const key = captain.getAttribute('data-utags_key')
    if (!key || typeof CSS === 'undefined' || !CSS.escape) return null
    return document.querySelector(
      '[data-utags_link="' + CSS.escape(key) + '"]'
    )
  }

  function findPostRoot(marked) {
    if (!marked) return null
    if (SITE === 'x') {
      // Legacy testid + new XDS plain article.
      return (
        marked.closest('article[data-testid="tweet"]') ||
        marked.closest('article')
      )
    }
    if (SITE === 'threads') {
      return marked.closest(THREADS_CARD)
    }
    if (SITE === 'tumblr') {
      return marked.closest(TUMBLR_CARD) || marked.parentElement
    }
    return null
  }

  // --- X ---

  function largerTweetImage(url) {
    try {
      const parsed = new URL(url)
      if (!/(^|\.)twimg\.com$/i.test(parsed.hostname)) return url
      if (parsed.searchParams.get('name')) {
        parsed.searchParams.set('name', 'large')
        return parsed.href
      }
      return url.replace(/:(small|thumb|medium|large|orig)$/i, ':large')
    } catch {
      return url
    }
  }

  function largerXProfileImage(url) {
    return url.replace(
      /_(?:normal|bigger|mini|x96|reasonably_small)(\.(?:jpe?g|png|webp|gif))(?:$|\?)/i,
      '_400x400$1'
    )
  }

  function isInsideQuotedTweet(el, article) {
    const nested = el.closest('article')
    return Boolean(nested && nested !== article && article.contains(nested))
  }

  function isXJunkMediaUrl(url) {
    return /profile_images|emoji|abs\.twimg\.com|\/hashflags\//i.test(url)
  }

  function isXVideoThumbUrl(url) {
    return /\/(?:amplify_video_thumb|ext_tw_video_thumb|tweet_video_thumb|video_thumb)\//i.test(
      url
    )
  }

  // Prefer the poster of the first video in DOM order (multi-video posts).
  function xVideoPosterUrl(video) {
    if (!video || video.tagName !== 'VIDEO') return ''
    const direct = absoluteHttpUrl(
      video.getAttribute('poster') || video.getAttribute('data-poster') || ''
    )
    if (direct && !isXJunkMediaUrl(direct)) return largerTweetImage(direct)

    const root =
      video.closest(
        '[data-testid="videoPlayer"], [data-testid="videoComponent"], [data-testid="tweetPhoto"], [data-testid="videoPlayer"]'
      ) || video.parentElement
    if (!root) return ''
    for (const img of root.querySelectorAll('img')) {
      const src = absoluteHttpUrl(rawImageUrl(img))
      if (!src || isXJunkMediaUrl(src)) continue
      if (isXVideoThumbUrl(src) || /pbs\.twimg\.com/i.test(src)) {
        return largerTweetImage(src)
      }
    }
    return ''
  }

  function coverFromX(article) {
    // 1) First video cover (multi-video → first in DOM order).
    const videos = article.querySelectorAll(
      '[data-testid="videoPlayer"] video, [data-testid="videoComponent"] video, [data-testid="tweetPhoto"] video, video'
    )
    for (const video of videos) {
      if (isInsideQuotedTweet(video, article)) continue
      const url = xVideoPosterUrl(video)
      if (url) return url
    }

    // 2) Video thumb images (poster may live as <img>, not video[poster]).
    for (const img of article.querySelectorAll('img')) {
      if (isInsideQuotedTweet(img, article)) continue
      const url = absoluteHttpUrl(rawImageUrl(img))
      if (!url || isXJunkMediaUrl(url) || !isXVideoThumbUrl(url)) continue
      return largerTweetImage(url)
    }

    // 3) Still / photo / card media (legacy testids + new XDS bare media).
    const mediaSelectors = [
      '[data-testid="tweetPhoto"] img',
      '[data-testid="card.layoutLarge.media"] img',
      '[data-testid="card.layoutSmall.media"] img',
      '[data-testid="card.wrapper"] img',
      'img[src*="pbs.twimg.com/media/"]',
      'img[src*="ton.twitter.com"]',
      'img[alt="Image"]',
      'img[alt="Embedded image"]',
    ]
    for (const selector of mediaSelectors) {
      for (const el of article.querySelectorAll(selector)) {
        if (isInsideQuotedTweet(el, article)) continue
        const url = largerTweetImage(absoluteHttpUrl(rawImageUrl(el)))
        if (!url || isXJunkMediaUrl(url) || /profile_images/i.test(url)) {
          continue
        }
        return url
      }
    }

    // Fallback: first large non-avatar image in the card.
    for (const el of article.querySelectorAll('img')) {
      if (isInsideQuotedTweet(el, article)) continue
      const url = largerTweetImage(absoluteHttpUrl(rawImageUrl(el)))
      if (!url || isXJunkMediaUrl(url) || /profile_images/i.test(url)) continue
      if (isTinyImage(el, 64)) continue
      return url
    }

    // 4) Author avatar.
    const avatarSelectors = [
      '[data-testid="Tweet-User-Avatar"] img',
      '[data-testid^="UserAvatar-Container"] img',
      '[data-post-avatar="true"] img',
      'img[alt^="@"][src*="profile_images"]',
      'a[href] img[src*="profile_images"]',
    ]
    for (const selector of avatarSelectors) {
      for (const el of article.querySelectorAll(selector)) {
        if (isInsideQuotedTweet(el, article)) continue
        const url = largerXProfileImage(absoluteHttpUrl(rawImageUrl(el)))
        if (url && /profile_images/i.test(url)) return url
      }
    }
    return ''
  }

  // --- Threads ---

  function threadsMediaHost(url) {
    try {
      return new URL(url).hostname
    } catch {
      return ''
    }
  }

  function isThreadsPostMediaUrl(url) {
    if (/\/t51\.\d+(?:\.\d+)*-15\//i.test(url)) return true
    const host = threadsMediaHost(url)
    return /(^|\.)cdninstagram\.com$|(^|\.)fbcdn\.net$/i.test(host)
  }

  function isThreadsAvatarUrl(url) {
    return /\/t51\.\d+(?:\.\d+)*-19\//i.test(url)
  }

  function isInsideNestedThreadsCard(el, container) {
    const nested = el.closest(THREADS_CARD)
    return Boolean(nested && nested !== container && container.contains(nested))
  }

  function coverFromThreads(container, postUrl) {
    let fallback = ''
    for (const el of container.querySelectorAll('img, video[poster]')) {
      if (isInsideNestedThreadsCard(el, container)) continue
      if (el.closest('nav, [role="toolbar"], [role="navigation"]')) continue
      if (isTinyImage(el, 64)) continue
      const url = absoluteHttpUrl(rawImageUrl(el))
      if (
        !url ||
        /emoji|rsrc\.php|static\.xx\.fbcdn|\/images\/icons\//i.test(url) ||
        isThreadsAvatarUrl(url)
      ) {
        continue
      }
      // Prefer known post media hosts, but keep any large http(s) image as fallback.
      if (isThreadsPostMediaUrl(url)) {
        if (/\/t51\.\d+(?:\.\d+)*-15\//i.test(url)) return url
        if (!fallback) fallback = url
        continue
      }
      if (!fallback && /\.(?:jpe?g|png|webp|gif)(?:$|\?)/i.test(url)) {
        fallback = url
      }
    }
    if (fallback) return fallback

    const username = (postUrl.match(/\/@([^/]+)\//) || [])[1]
    const user = username ? username.toLowerCase() : ''
    for (const el of container.querySelectorAll('img')) {
      if (isInsideNestedThreadsCard(el, container)) continue
      const url = absoluteHttpUrl(rawImageUrl(el))
      if (!url || /emoji|rsrc\.php|static\.xx\.fbcdn/i.test(url)) continue
      if (isThreadsAvatarUrl(url)) return url
      if (isThreadsPostMediaUrl(url) && user) {
        const link = el.closest('a[href*="/@"]')
        const href = (link && link.getAttribute('href')) || ''
        if (new RegExp('/@' + user + '(?:/|$)', 'i').test(href)) return url
      }
      // Last resort: first profile-looking image in the card.
      if (
        user &&
        el.closest('a[href*="/@' + user + '"]') &&
        !isTinyImage(el, 24)
      ) {
        return url
      }
    }
    return ''
  }

  // --- Tumblr ---

  function isTumblrAvatarUrl(url) {
    return /\/avatar_|_avatar\.|\/v2\/blog\/[^/]+\/avatar/i.test(url)
  }

  function largerTumblrAvatar(url) {
    return url
      .replace(
        /_(?:16|24|30|32|40|48|64|96|128)(\.(?:jpe?g|png|gif|webp))(?:$|\?)/i,
        '_512$1'
      )
      .replace(/\/avatar\/(?:16|24|30|32|40|48|64|96|128)(?:$|\?)/i, '/avatar/512')
  }

  function isTumblrAvatarEl(el) {
    let node = el
    for (let i = 0; i < 5 && node; i++) {
      const className = typeof node.className === 'string' ? node.className : ''
      const testId = node.getAttribute('data-testid') || ''
      if (
        /avatar|blog-card|reblog-header|blog-link/i.test(className + ' ' + testId)
      ) {
        return true
      }
      node = node.parentElement
    }
    return false
  }

  function isJunkTumblrMedia(url) {
    if (/assets\.tumblr\.com|static\.tumblr\.com|\/avatar_|_avatar\./i.test(url)) {
      return true
    }
    return /_(?:16|24|30|32|40|48|64)\.(?:jpe?g|png|gif|webp)(?:$|\?)/i.test(url)
  }

  function coverFromTumblr(container) {
    for (const el of container.querySelectorAll(
      'img, video[poster], video[data-poster]'
    )) {
      if (el.closest('nav')) continue
      if (isTumblrAvatarEl(el) || isTinyImage(el, 64)) continue
      const url = absoluteHttpUrl(rawImageUrl(el))
      if (!url || isJunkTumblrMedia(url)) continue
      let host = ''
      try {
        host = new URL(url).hostname
      } catch {
        host = ''
      }
      if (
        /(?:^|\.)media\.tumblr\.com$/i.test(host) ||
        /\.(?:jpe?g|png|gif|webp)(?:$|\?)/i.test(url)
      ) {
        return url
      }
    }

    for (const el of container.querySelectorAll('img')) {
      if (el.closest('nav, button, [role="button"]')) continue
      const url = absoluteHttpUrl(rawImageUrl(el))
      if (!url || /assets\.tumblr\.com|static\.tumblr\.com/i.test(url)) continue
      if (isTumblrAvatarUrl(url) || isTumblrAvatarEl(el)) {
        return largerTumblrAvatar(url)
      }
    }
    return ''
  }

  function findCover(captain) {
    const marked = findMarkedElement(captain)
    const root = findPostRoot(marked)
    if (!root) return ''
    const key =
      captain.getAttribute('data-utags_key') ||
      (marked && marked.getAttribute('data-utags_link')) ||
      ''

    if (SITE === 'x') return coverFromX(root)
    if (SITE === 'threads') return coverFromThreads(root, key)
    if (SITE === 'tumblr') return coverFromTumblr(root)
    return ''
  }

  function coverFromRoot(root, key) {
    if (!root) return ''
    if (SITE === 'x') return coverFromX(root)
    if (SITE === 'threads') return coverFromThreads(root, key)
    if (SITE === 'tumblr') return coverFromTumblr(root)
    return ''
  }

  function findForcePageRoot() {
    if (SITE === 'x') {
      const legacy = document.querySelectorAll('article[data-testid="tweet"]')
      const articles =
        legacy.length > 0
          ? legacy
          : [...document.querySelectorAll('article')].filter((article) => {
              const parent = article.parentElement
              return Boolean(parent && !parent.closest('article'))
            })
      if (!FORCE_PAGE_KEY) return articles[0] || null
      for (const article of articles) {
        const wrap = article.closest('[data-href*="/status/"]')
        if (wrap) {
          try {
            const href = new URL(
              wrap.getAttribute('data-href') || '',
              location.href
            ).href
            if (keysLooselyMatch(href, FORCE_PAGE_KEY)) return article
          } catch {
            // ignore
          }
        }
        for (const link of article.querySelectorAll('a[href*="/status/"]')) {
          try {
            const href = new URL(link.getAttribute('href') || '', location.href)
              .href
            if (keysLooselyMatch(href, FORCE_PAGE_KEY)) return article
          } catch {
            // ignore
          }
        }
      }
      return articles[0] || null
    }
    if (SITE === 'threads') {
      const cards = document.querySelectorAll(THREADS_CARD)
      for (const card of cards) {
        for (const link of card.querySelectorAll('a[href*="/post/"]')) {
          const href = link.getAttribute('href') || ''
          if (!FORCE_PAGE_KEY || keysLooselyMatch(href, FORCE_PAGE_KEY)) {
            return card
          }
        }
      }
      for (const card of cards) {
        if (card.querySelector('a[href*="/post/"]')) return card
      }
      return null
    }
    if (SITE === 'tumblr') {
      return document.querySelector(TUMBLR_CARD)
    }
    return null
  }

  function collectForceKeys() {
    const keys = []
    const push = (value) => {
      if (!value || keys.includes(value)) return
      keys.push(value)
    }
    push(FORCE_PAGE_KEY)
    push(pageBookmarkKey())
    for (const el of document.querySelectorAll('[data-utags_link]')) {
      const link = el.getAttribute('data-utags_link')
      if (!link) continue
      if (!FORCE_PAGE_KEY || keysLooselyMatch(link, FORCE_PAGE_KEY)) push(link)
    }
    for (const el of document.querySelectorAll(
      'a[href*="/post/"], a[href*="/status/"]'
    )) {
      const href = el.getAttribute('href') || ''
      if (!href) continue
      try {
        const abs = new URL(href, location.href).href
        if (!FORCE_PAGE_KEY || keysLooselyMatch(abs, FORCE_PAGE_KEY)) push(abs)
      } catch {
        // ignore
      }
    }
    return keys
  }

  function findForcePageKey() {
    const keys = collectForceKeys()
    return keys[0] || pageBookmarkKey()
  }

  async function tryForceExtractFromPage() {
    if (!isForceRefreshMode()) return
    const keys = collectForceKeys()
    const key = keys[0] || FORCE_PAGE_KEY || pageBookmarkKey()
    const root = findForcePageRoot()

    const cover = coverFromRoot(root, key)
    if (!cover || !isHttpUrl(cover)) return
    void finishForceRefresh(key, cover, keys)
  }

  function readMeta(captain) {
    const raw = captain.getAttribute('data-utags_meta')
    if (!raw) return {}
    try {
      const meta = JSON.parse(raw)
      if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null
      return meta
    } catch {
      return null
    }
  }

  function writeMeta(captain, meta) {
    const next = JSON.stringify(meta)
    if (captain.getAttribute('data-utags_meta') !== next) {
      captain.setAttribute('data-utags_meta', next)
    }
  }
  function syncCaptain(captain) {
    const key = captain.getAttribute('data-utags_key')
    if (!key) return
    const meta = readMeta(captain)
    if (!meta) return

    if (shouldForceKey(key)) {
      storedCovers.set(key, '')
      const cover = findCover(captain)
      if (!cover || !isHttpUrl(cover)) return
      if (meta.coverImage !== cover) {
        meta.coverImage = cover
        writeMeta(captain, meta)
      }
      void finishForceRefresh(key, cover)
      return
    }

    const stored = storedCovers.has(key) ? storedCovers.get(key) : undefined
    if (stored) {
      if (meta.coverImage && meta.coverImage !== stored) {
        delete meta.coverImage
        writeMeta(captain, meta)
      }
      return
    }
    const isNew = captain.classList.contains('utags_captain_tag')
    if (stored === undefined && !isNew) return
    const cover = findCover(captain)
    if (!cover || !isHttpUrl(cover) || meta.coverImage === cover) return
    if (meta.coverImage && meta.coverImage !== cover) return
    if (meta.coverImage !== cover) {
      meta.coverImage = cover
      writeMeta(captain, meta)
    }
  }

  let scheduled = false
  let promptPoll = 0

  function isTagPromptOpen() {
    return Boolean(document.querySelector('.utags_prompt'))
  }

  function pauseWhilePromptOpen() {
    if (promptPoll) return
    promptPoll = window.setInterval(() => {
      if (isTagPromptOpen()) return
      window.clearInterval(promptPoll)
      promptPoll = 0
      schedule()
    }, 400)
  }

  function schedule() {
    if (SITE === 'webapp') return
    // Don't compete with the tag input for the main thread (esp. iPad).
    if (isTagPromptOpen()) {
      pauseWhilePromptOpen()
      return
    }
    if (scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      if (SITE === 'webapp' || isTagPromptOpen()) {
        if (isTagPromptOpen()) pauseWhilePromptOpen()
        return
      }
      for (const captain of document.querySelectorAll(CAPTAIN_SELECTOR)) {
        syncCaptain(captain)
      }
      if (FORCE_REFRESH) tryForceExtractFromPage()
    })
  }

  async function loadInitialStore() {
    try {
      const raw = await gmGet(STORE_KEY)
      rememberStore(STORE_KEY, raw)
    } catch {
      // ignore
    }
  }

  function startForceRetryLoop() {
    if (forceRetryTimer || !FORCE_REFRESH) return
    let tries = 0
    forceRetryTimer = window.setInterval(() => {
      tries += 1
      schedule()
      if (forceFinished || tries >= 60) {
        clearInterval(forceRetryTimer)
        forceRetryTimer = 0
        if (!forceFinished) {
          console.warn(
            '[utags-ext-post-cover] force refresh timed out; no cover found'
          )
        }
      }
    }, 500)
  }

  function start() {
    if (!SITE || SITE === 'webapp') return
    const root = document.documentElement
    if (!root) {
      document.addEventListener('DOMContentLoaded', start, { once: true })
      return
    }
    if (typeof BroadcastChannel === 'function') {
      const channel = new BroadcastChannel('gm_value_change_channel')
      channel.addEventListener('message', (event) => {
        const data = event.data
        if (!data) return
        rememberStore(data.key, data.newValue)
        schedule()
      })
    }
    const observer = new MutationObserver(schedule)
    observer.observe(root, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: [
        'src',
        'srcset',
        'poster',
        'data-src',
        'data-utags_meta',
        'data-utags_key',
        'data-utags_link',
      ],
    })
    document.addEventListener('pointerdown', schedule, true)
    document.addEventListener('mousedown', schedule, true)
    document.addEventListener('touchstart', schedule, true)
    void loadInitialStore().then(schedule)
    schedule()
    startForceRetryLoop()
    // Recover force mode from GM pending task if URL flags were lost.
    void activatePendingForceRefresh().then((activated) => {
      if (!activated) return
      startForceRetryLoop()
      schedule()
    })
  }

  start()
})()
