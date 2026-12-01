// ==UserScript==
// @name                 UTags Ext - Purge Weibo Covers (one-shot)
// @name:zh-CN           UTags 扩展 - 清理微博封面（一次性）
// @namespace            https://github.com/hanzhsun/utags-extension
// @homepageURL          https://github.com/hanzhsun/utags-extension#readme
// @supportURL           https://github.com/hanzhsun/utags-extension/issues
// @version              0.1.0
// @description          One-shot cleanup: remove Weibo / data: / sinaimg coverImage values from GM urlmap and webapp localStorage. Disable or delete this script after it runs.
// @description:zh-CN    一次性清理：从 GM urlmap 与 webapp localStorage 删除微博 / data: / sinaimg 封面。跑完后请禁用或删除本脚本。
// @author               hanzhsun
// @license              MIT
// @match                http://127.0.0.1:*/*
// @match                http://localhost:*/*
// @match                https://utags.link/*
// @match                https://*.utags.link/*
// @match                https://*/*
// @match                http://*/*
// @grant                GM.getValue
// @grant                GM.setValue
// @grant                GM_getValue
// @grant                GM_setValue
// @run-at               document-idle
// ==/UserScript==
//
;(() => {
  'use strict'

  const STORE_KEY = 'extension.utags.urlmap'
  const WEBAPP_KEY = 'utags-bookmarks'
  const DONE_KEY = 'utags.purge.weibo.covers.done'

  function isWeiboHost(host) {
    const h = String(host || '')
      .replace(/^www\./, '')
      .toLowerCase()
    return (
      h === 'weibo.com' ||
      h === 's.weibo.com' ||
      h === 'm.weibo.cn' ||
      h === 'weibo.cn'
    )
  }

  function isWeiboKey(key) {
    try {
      return isWeiboHost(new URL(key).hostname)
    } catch {
      return /weibo\.c(om|n)/i.test(String(key || ''))
    }
  }

  function shouldDropCover(key, cover) {
    if (typeof cover !== 'string' || !cover) return false
    if (isWeiboKey(key)) return true
    if (cover.startsWith('data:')) return true
    if (/sinaimg\.cn/i.test(cover)) return true
    return false
  }

  function stripStore(store) {
    if (!store || typeof store !== 'object' || !store.data) {
      return { store, stripped: 0 }
    }
    let stripped = 0
    for (const [key, entry] of Object.entries(store.data)) {
      if (!entry || typeof entry !== 'object' || !entry.meta) continue
      if (typeof entry.meta.coverImage !== 'string') continue
      if (!shouldDropCover(key, entry.meta.coverImage)) continue
      delete entry.meta.coverImage
      delete entry.meta.coverRefreshAt
      stripped++
    }
    if (stripped > 0) {
      if (!store.meta || typeof store.meta !== 'object') store.meta = {}
      store.meta.updated = Date.now()
    }
    return { store, stripped }
  }

  function parseMaybeJson(raw) {
    if (raw == null || raw === '') return null
    if (typeof raw === 'object') return raw
    if (typeof raw !== 'string') return null
    try {
      return JSON.parse(raw)
    } catch {
      return null
    }
  }

  async function gmGet(key) {
    if (typeof GM !== 'undefined' && typeof GM.getValue === 'function') {
      return GM.getValue(key, null)
    }
    if (typeof GM_getValue === 'function') return GM_getValue(key, null)
    throw new Error('GM.getValue unavailable')
  }

  async function gmSet(key, value) {
    if (typeof GM !== 'undefined' && typeof GM.setValue === 'function') {
      return GM.setValue(key, value)
    }
    if (typeof GM_setValue === 'function') {
      GM_setValue(key, value)
      return
    }
    throw new Error('GM.setValue unavailable')
  }

  async function purgeGm() {
    const raw = await gmGet(STORE_KEY)
    const store = parseMaybeJson(raw)
    if (!store) return 0
    const { store: next, stripped } = stripStore(store)
    if (stripped === 0) return 0
    // GM helpers in UTags usually store a JSON string.
    await gmSet(STORE_KEY, JSON.stringify(next))
    return stripped
  }

  function purgeLocalStorage() {
    try {
      const raw = localStorage.getItem(WEBAPP_KEY)
      if (!raw) return 0
      const store = parseMaybeJson(raw)
      if (!store) return 0
      const { store: next, stripped } = stripStore(store)
      if (stripped === 0) return 0
      localStorage.setItem(WEBAPP_KEY, JSON.stringify(next))
      return stripped
    } catch (error) {
      console.warn('[utags-purge-weibo-covers] localStorage failed', error)
      return 0
    }
  }

  async function main() {
    try {
      const already = await gmGet(DONE_KEY)
      if (already === '1' || already === true) {
        console.info(
          '[utags-purge-weibo-covers] already done; disable/delete this script'
        )
        return
      }
    } catch {
      // continue
    }

    let gmStripped = 0
    let lsStripped = 0
    try {
      gmStripped = await purgeGm()
    } catch (error) {
      console.warn('[utags-purge-weibo-covers] GM purge failed', error)
    }
    lsStripped = purgeLocalStorage()

    try {
      await gmSet(DONE_KEY, '1')
    } catch {
      // ignore
    }

    const msg =
      '[utags-purge-weibo-covers] done. GM removed ' +
      gmStripped +
      ', localStorage removed ' +
      lsStripped +
      '. Please disable or delete this userscript.'
    console.info(msg)
    try {
      window.alert(
        '微博封面清理完成。\nGM: ' +
          gmStripped +
          ' 条\nlocalStorage: ' +
          lsStripped +
          ' 条\n\n请禁用或删除本脚本（UTags Ext - Purge Weibo Covers）。'
      )
    } catch {
      // ignore
    }
  }

  void main()
})()
