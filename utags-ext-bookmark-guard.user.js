// ==UserScript==
// @name                 UTags Ext - Bookmark Guard
// @name:zh-CN           UTags 扩展 - 书签防抹
// @namespace            https://github.com/hanzhsun/utags-extension
// @homepageURL          https://github.com/hanzhsun/utags-extension#readme
// @supportURL           https://github.com/hanzhsun/utags-extension/issues
// @version              0.1.1
// @description          Keep tagged post bookmarks from being hard-wiped by sync. Restores GM + utags.link UI (updateBookmarksStore). Does not modify the UTags main script.
// @description:zh-CN    防止帖文书签被同步硬删；写回 GM，并派发 updateBookmarksStore 刷新 utags.link 界面（不改主脚本）。
// @author               hanzhsun
// @license              MIT
// @match                https://threads.com/*
// @match                https://www.threads.com/*
// @match                https://threads.net/*
// @match                https://www.threads.net/*
// @match                https://x.com/*
// @match                https://twitter.com/*
// @match                https://tumblr.com/*
// @match                https://www.tumblr.com/*
// @match                https://*.tumblr.com/*
// @match                https://weibo.com/*
// @match                https://www.weibo.com/*
// @match                https://s.weibo.com/*
// @match                https://m.weibo.cn/*
// @match                https://weibo.cn/*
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
// @run-at               document-start
// ==/UserScript==
//
// Symptom: site page still shows tags (tab memory/GM), but utags.link
// appears then vanishes after a while (Threads / Weibo). Sync merge
// HARD-deletes local-only keys (`localDeletions` → delete, nothing in
// `._DELETED_`). Writing localStorage alone is not enough — webapp UI
// listens for `updateBookmarksStore` and reloads from localStorage.
// Also hook localStorage.setItem so later sync persists cannot drop
// guarded posts.
//
;(() => {
  'use strict'

  const STORE_KEY = 'extension.utags.urlmap'
  const WEBAPP_KEY = 'utags-bookmarks'
  const GUARD_KEY = 'extension.utags.ext.bookmark_guard'
  const DELETED_TAG = '._DELETED_'
  const GUARD_MS = 30 * 24 * 60 * 1000
  const TOUCH_PAD_MS = 2000
  const SCAN_MS = 1000

  // Align with utags-ext-weibo-post getCanonicalPostUrl reserved segments.
  const WEIBO_RESERVED_FIRST = new Set([
    'u',
    'n',
    'p',
    'tv',
    'login',
    'signup',
    'signin',
    'ajax',
    'home',
    'explore',
    'news',
    'hot',
    'search',
    'detail',
    'status',
    'profile',
    'settings',
    'messages',
    'favicon',
    'about',
    'help',
    'newlogin',
    'passport',
    'logout',
    'register',
  ])
  const WEIBO_RESERVED_SECOND = new Set([
    'follow',
    'fans',
    'photos',
    'photo',
    'video',
    'weibo',
    'manage',
    'like',
    'info',
    'home',
    'profile',
    'search',
    'tag',
    'tags',
    'album',
    'videos',
    'article',
    'articles',
  ])

  const guarded = new Map()
  let restoreInFlight = false
  let touchInFlight = false
  let injectingWeb = false

  function pageWindow() {
    try {
      if (typeof unsafeWindow !== 'undefined' && unsafeWindow) return unsafeWindow
    } catch {
      // ignore
    }
    return window
  }

  function isWeiboPostUrl(key) {
    try {
      const url = new URL(key)
      const host = url.hostname.replace(/^www\./, '').toLowerCase()
      if (
        host !== 'weibo.com' &&
        host !== 's.weibo.com' &&
        host !== 'm.weibo.cn' &&
        host !== 'weibo.cn'
      ) {
        return false
      }
      const path = url.pathname.replace(/\/+$/, '')
      if (/^\/detail\/\d+$/.test(path)) return true
      if (/^\/status\/[A-Za-z0-9]+$/.test(path)) return true
      const match = path.match(/^\/([^/]+)\/([A-Za-z0-9]+)$/)
      if (
        match &&
        !WEIBO_RESERVED_FIRST.has(match[1].toLowerCase()) &&
        !WEIBO_RESERVED_SECOND.has(match[2].toLowerCase()) &&
        match[2].length >= 6
      ) {
        return true
      }
      return false
    } catch {
      return false
    }
  }

  function isGuardedUrl(key) {
    if (!key || typeof key !== 'string') return false
    if (!/^https?:\/\//i.test(key)) return false
    if (/\/@[^/]+\/post\/[^/]+/i.test(key)) return true
    if (/\/(?:status|statuses)\/\d+/i.test(key)) return true
    if (/tumblr\.com/i.test(key) && /\/post\/\d+/i.test(key)) return true
    if (isWeiboPostUrl(key)) return true
    return false
  }

  function tagsOf(entry) {
    return entry && Array.isArray(entry.tags) ? entry.tags : []
  }

  function activeTags(entry) {
    return tagsOf(entry).filter((tag) => tag && tag !== DELETED_TAG)
  }

  function isActiveEntry(entry) {
    return Boolean(entry && typeof entry === 'object' && activeTags(entry).length)
  }

  function isSoftDeleted(entry) {
    return Boolean(
      entry &&
        typeof entry === 'object' &&
        tagsOf(entry).includes(DELETED_TAG) &&
        activeTags(entry).length === 0
    )
  }

  function cloneEntry(entry) {
    return JSON.parse(JSON.stringify(entry))
  }

  function bumpEntry(entry, now) {
    const next = cloneEntry(entry)
    if (!next.meta || typeof next.meta !== 'object') next.meta = {}
    next.meta.updated = now
    next.meta.updated2 = now
    delete next.deletedMeta
    next.tags = activeTags(next)
    return next
  }

  function entryUpdated(entry) {
    const meta = entry && entry.meta ? entry.meta : {}
    return Math.max(
      Number(meta.updated) || 0,
      Number(meta.updated2) || 0,
      Number(meta.updated3) || 0,
      Number(meta.created) || 0
    )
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

  function getPageLocalStorage() {
    const win = pageWindow()
    try {
      if (win && win.localStorage) return win.localStorage
    } catch {
      // ignore
    }
    try {
      return localStorage
    } catch {
      return null
    }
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

  function dispatchWebappReload() {
    const win = pageWindow()
    try {
      win.dispatchEvent(new CustomEvent('updateBookmarksStore'))
    } catch {
      // ignore
    }
    try {
      if (win !== window) {
        window.dispatchEvent(new CustomEvent('updateBookmarksStore'))
      }
    } catch {
      // ignore
    }
  }

  function pruneGuarded(now) {
    for (const [key, item] of guarded) {
      if (!item || now - item.at > GUARD_MS) guarded.delete(key)
    }
  }

  function rememberEntry(key, entry, now) {
    if (!isGuardedUrl(key) || !isActiveEntry(entry)) return
    const prev = guarded.get(key)
    guarded.set(key, {
      at: prev && prev.at ? prev.at : now,
      seen: now,
      entry: cloneEntry(entry),
    })
  }

  function dropGuard(key) {
    guarded.delete(key)
  }

  function ingestStore(store, now) {
    if (!store || !store.data) return
    for (const [key, entry] of Object.entries(store.data)) {
      if (!isGuardedUrl(key)) continue
      if (isSoftDeleted(entry)) {
        dropGuard(key)
        continue
      }
      if (isActiveEntry(entry)) rememberEntry(key, entry, now)
    }
  }

  function collectHardMissing(store, now) {
    pruneGuarded(now)
    const missing = []
    for (const [key, item] of guarded) {
      if (now - item.at > GUARD_MS) continue
      const current = store && store.data ? store.data[key] : null
      if (isSoftDeleted(current)) {
        dropGuard(key)
        continue
      }
      if (!isActiveEntry(current)) missing.push([key, item])
    }
    return missing
  }

  function mergeGuardedIntoStore(store, now) {
    if (!store || !store.data) return { store, changed: false, keys: [] }
    if (!store.meta || typeof store.meta !== 'object') store.meta = {}
    pruneGuarded(now)
    const keys = []
    let changed = false
    for (const [key, item] of guarded) {
      if (now - item.at > GUARD_MS) continue
      const current = store.data[key]
      if (isSoftDeleted(current)) {
        dropGuard(key)
        continue
      }
      if (isActiveEntry(current)) {
        rememberEntry(key, current, now)
        continue
      }
      store.data[key] = bumpEntry(item.entry, now + TOUCH_PAD_MS)
      rememberEntry(key, store.data[key], now)
      keys.push(key)
      changed = true
    }
    if (changed) store.meta.updated = now + TOUCH_PAD_MS
    return { store, changed, keys }
  }

  async function persistGuardSide() {
    const now = Date.now()
    pruneGuarded(now)
    const payload = {
      at: now,
      items: Object.fromEntries(
        Array.from(guarded.entries()).map(([key, item]) => [
          key,
          { at: item.at, seen: item.seen || item.at, entry: item.entry },
        ])
      ),
    }
    try {
      await gmSet(GUARD_KEY, JSON.stringify(payload))
    } catch {
      // ignore
    }
  }

  async function loadGuardSide() {
    try {
      const raw = await gmGet(GUARD_KEY)
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw
      if (!parsed || typeof parsed !== 'object' || !parsed.items) return
      const now = Date.now()
      for (const [key, item] of Object.entries(parsed.items)) {
        if (!item || !item.entry || now - (Number(item.at) || 0) > GUARD_MS) {
          continue
        }
        if (!isGuardedUrl(key) || !isActiveEntry(item.entry)) continue
        guarded.set(key, {
          at: Number(item.at) || now,
          seen: Number(item.seen) || Number(item.at) || now,
          entry: item.entry,
        })
      }
    } catch {
      // ignore
    }
  }

  async function restoreToGm(missing) {
    if (!missing.length || restoreInFlight) return false
    restoreInFlight = true
    try {
      for (let attempt = 0; attempt < 6; attempt++) {
        const raw = await gmGet(STORE_KEY)
        const store = parseStore(raw) || {
          data: {},
          meta: {
            databaseVersion: 3,
            created: Date.now(),
            updated: Date.now(),
          },
        }
        if (!store.meta || typeof store.meta !== 'object') store.meta = {}
        const baseUpdated = Number(store.meta.updated) || 0
        const now = Date.now()
        const merged = mergeGuardedIntoStore(store, now)
        if (!merged.changed) {
          await persistGuardSide()
          return false
        }

        const rawLatest = await gmGet(STORE_KEY)
        const latest = parseStore(rawLatest)
        if (
          latest &&
          latest.meta &&
          (Number(latest.meta.updated) || 0) !== baseUpdated
        ) {
          continue
        }

        await gmSet(STORE_KEY, JSON.stringify(merged.store))
        console.info(
          '[utags-ext-bookmark-guard] restored GM bookmarks',
          merged.keys
        )
        await persistGuardSide()
        return true
      }
      console.warn('[utags-ext-bookmark-guard] restore GM gave up')
      return false
    } catch (error) {
      console.warn('[utags-ext-bookmark-guard] restore GM failed', error)
      return false
    } finally {
      restoreInFlight = false
    }
  }

  function writeWebappStore(store, keys) {
    const storage = getPageLocalStorage()
    if (!storage) return false
    injectingWeb = true
    try {
      storage.setItem(WEBAPP_KEY, JSON.stringify(store))
    } finally {
      injectingWeb = false
    }
    dispatchWebappReload()
    if (keys && keys.length) {
      console.info('[utags-ext-bookmark-guard] restored webapp bookmarks', keys)
    }
    void persistGuardSide()
    return true
  }

  function restoreToWebapp(missing) {
    if (!isWebappHost() || !missing.length) return false
    const storage = getPageLocalStorage()
    if (!storage) return false
    const store = parseStore(storage.getItem(WEBAPP_KEY))
    if (!store) return false
    const now = Date.now()
    const merged = mergeGuardedIntoStore(store, now)
    if (!merged.changed) return false
    return writeWebappStore(merged.store, merged.keys)
  }

  // Prefer live GM entries over stale snapshots when filling webapp holes.
  async function reconcileWebappFromGm() {
    if (!isWebappHost()) return false
    const storage = getPageLocalStorage()
    if (!storage) return false
    const webStore = parseStore(storage.getItem(WEBAPP_KEY))
    if (!webStore) return false
    const gmStore = parseStore(await gmGet(STORE_KEY))
    const now = Date.now()
    ingestStore(gmStore, now)
    ingestStore(webStore, now)

    if (!webStore.meta || typeof webStore.meta !== 'object') webStore.meta = {}
    const keys = []
    let changed = false

    const consider = (key, entry) => {
      if (!isGuardedUrl(key) || !isActiveEntry(entry)) return
      const current = webStore.data[key]
      if (isSoftDeleted(current)) {
        dropGuard(key)
        return
      }
      if (isActiveEntry(current)) {
        rememberEntry(key, current, now)
        return
      }
      webStore.data[key] = bumpEntry(entry, now + TOUCH_PAD_MS)
      rememberEntry(key, webStore.data[key], now)
      keys.push(key)
      changed = true
    }

    if (gmStore && gmStore.data) {
      for (const [key, entry] of Object.entries(gmStore.data)) consider(key, entry)
    }
    for (const [key, item] of guarded) consider(key, item.entry)

    if (!changed) return false
    webStore.meta.updated = now + TOUCH_PAD_MS
    return writeWebappStore(webStore, keys)
  }

  function mergeGuardedIntoRawWebValue(rawValue) {
    const store = parseStore(rawValue)
    if (!store) return rawValue
    const now = Date.now()
    const merged = mergeGuardedIntoStore(store, now)
    if (!merged.changed) return rawValue
    console.info(
      '[utags-ext-bookmark-guard] blocked webapp wipe of',
      merged.keys
    )
    return JSON.stringify(merged.store)
  }

  function hookWebappLocalStorage() {
    if (!isWebappHost()) return
    const storage = getPageLocalStorage()
    if (!storage || storage.__utagsBookmarkGuardHooked) return
    const rawSetItem = storage.setItem.bind(storage)
    storage.setItem = function utagsGuardSetItem(key, value) {
      if (!injectingWeb && key === WEBAPP_KEY) {
        const next = mergeGuardedIntoRawWebValue(value)
        const result = rawSetItem(key, next)
        if (next !== value) {
          // Sync just persisted a store missing guarded posts — force UI reload.
          queueMicrotask(() => dispatchWebappReload())
        }
        return result
      }
      return rawSetItem(key, value)
    }
    storage.__utagsBookmarkGuardHooked = true
    console.info('[utags-ext-bookmark-guard] hooked webapp localStorage.setItem')
  }

  async function touchGuardedInGm() {
    if (!guarded.size || touchInFlight || restoreInFlight) return false
    touchInFlight = true
    try {
      for (let attempt = 0; attempt < 4; attempt++) {
        const raw = await gmGet(STORE_KEY)
        const store = parseStore(raw)
        if (!store || !store.data) return false
        if (!store.meta || typeof store.meta !== 'object') store.meta = {}
        const baseUpdated = Number(store.meta.updated) || 0
        const now = Date.now()
        const stamp = now + TOUCH_PAD_MS
        let changed = false
        const touched = []

        for (const key of guarded.keys()) {
          const entry = store.data[key]
          if (isSoftDeleted(entry)) {
            dropGuard(key)
            continue
          }
          if (!isActiveEntry(entry)) continue
          // Refresh about once a minute so delayed auto-sync still sees them
          // as newer than lastSyncTime, without hammering storage.
          if (now - entryUpdated(entry) < 50 * 1000) {
            rememberEntry(key, entry, now)
            continue
          }
          entry.meta =
            entry.meta && typeof entry.meta === 'object' ? entry.meta : {}
          entry.meta.updated = stamp
          entry.meta.updated2 = stamp
          rememberEntry(key, entry, now)
          touched.push(key)
          changed = true
        }

        if (!changed) return false

        const rawLatest = await gmGet(STORE_KEY)
        const latest = parseStore(rawLatest)
        if (
          latest &&
          latest.meta &&
          (Number(latest.meta.updated) || 0) !== baseUpdated
        ) {
          continue
        }

        store.meta.updated = stamp
        await gmSet(STORE_KEY, JSON.stringify(store))
        console.info('[utags-ext-bookmark-guard] refreshed timestamps', touched)
        await persistGuardSide()
        return true
      }
      return false
    } catch (error) {
      console.warn('[utags-ext-bookmark-guard] touch failed', error)
      return false
    } finally {
      touchInFlight = false
    }
  }

  async function scanGm() {
    const raw = await gmGet(STORE_KEY)
    const store = parseStore(raw)
    const now = Date.now()
    ingestStore(store, now)
    const missing = collectHardMissing(store, now)
    if (missing.length) {
      await restoreToGm(missing)
    } else {
      await touchGuardedInGm()
      await persistGuardSide()
    }
    if (isWebappHost()) await reconcileWebappFromGm()
  }

  function scanWebapp() {
    if (!isWebappHost()) return
    hookWebappLocalStorage()
    const storage = getPageLocalStorage()
    if (!storage) return
    const store = parseStore(storage.getItem(WEBAPP_KEY))
    const now = Date.now()
    ingestStore(store, now)
    const missing = collectHardMissing(store, now)
    if (missing.length) restoreToWebapp(missing)
  }

  async function start() {
    await loadGuardSide()
    hookWebappLocalStorage()
    console.info(
      '[utags-ext-bookmark-guard] 0.1.1 active, snapshots=',
      guarded.size
    )
    await scanGm()
    scanWebapp()

    gmAddValueChangeListener(STORE_KEY, () => {
      void scanGm()
    })

    window.setInterval(() => {
      void scanGm()
    }, SCAN_MS)

    if (isWebappHost()) {
      window.setInterval(scanWebapp, SCAN_MS)
      window.addEventListener('storage', (event) => {
        if (event.key === WEBAPP_KEY) scanWebapp()
      })
      // App may replace localStorage reference after boot — re-hook.
      window.setInterval(hookWebappLocalStorage, 3000)
    }
  }

  void start()
})()
