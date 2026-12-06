// ==UserScript==
// @name                 UTags Ext - Threads Post Tags
// @name:zh-CN           UTags 扩展 - Threads 帖文标签
// @namespace            https://github.com/hanzhsun/utags-extension
// @homepageURL          https://github.com/hanzhsun/utags-extension#readme
// @supportURL           https://github.com/hanzhsun/utags-extension/issues
// @version              0.1.4
// @description          Add UTags to individual Threads posts from the Repost button.
// @description:zh-CN    通过 Threads 帖子的 Repost 按钮添加 UTags 标签。
// @author               hanzhsun
// @license              MIT
// @match                https://threads.com/*
// @match                https://www.threads.com/*
// @match                https://threads.net/*
// @match                https://www.threads.net/*
// @noframes
// @run-at               document-idle
// ==/UserScript==
//
// Requires the UTags main script with support for data-utags_link and icon buttons.
// Hang on Repost (same strategy as X retweet). Bookmarks vanishing on utags.link
// is handled by utags-ext-bookmark-guard, not by the hang target.
;(() => {
  'use strict'

  const POST_LINK_SELECTOR = 'a[href*="/post/"]'
  const POST_CONTAINER_SELECTOR =
    'article, [role="article"], [data-pressable-container="true"]'
  const REPOST_LABEL_RE = /^(repost|unrepost|remove repost|转发|轉發)\b/i
  // Clear leftover markers from deprecated 0.1.3 permalink hang.
  const STALE_MARKER_SELECTOR = [
    'a[href*="/post/"][data-utags_type="post"][data-utags_link]',
    'button[data-utags_type="post"][data-utags_link]',
    '[role="button"][data-utags_type="post"][data-utags_link]',
  ].join(', ')

  function getPostUrl(href) {
    try {
      const url = new URL(href, location.href)
      const host = url.hostname.replace(/^www\./, '')
      if (!['threads.com', 'threads.net'].includes(host)) return null
      const match = url.pathname.match(/^\/@([^/]+)\/post\/([^/]+)/)
      if (!match) return null
      return `https://www.threads.com/@${match[1].toLowerCase()}/post/${match[2]}`
    } catch {
      return null
    }
  }

  function isInsideNestedCard(el, container) {
    const nested = el.closest(POST_CONTAINER_SELECTOR)
    return Boolean(nested && nested !== container && container.contains(nested))
  }

  function labelOf(el) {
    if (el.tagName === 'TITLE' || el.tagName === 'title') {
      return (el.textContent || '').trim()
    }
    return (el.getAttribute('aria-label') || el.getAttribute('title') || '').trim()
  }

  function findRepostButton(container) {
    for (const el of container.querySelectorAll('svg title, [aria-label], [title]')) {
      if (isInsideNestedCard(el, container)) continue
      if (!REPOST_LABEL_RE.test(labelOf(el))) continue
      const button = el.closest('button, [role="button"]')
      if (
        !button ||
        !container.contains(button) ||
        isInsideNestedCard(button, container)
      ) {
        continue
      }
      return button
    }
    return null
  }

  function findPostContainer(postLink) {
    let container =
      postLink.closest(POST_CONTAINER_SELECTOR) || postLink.parentElement
    for (
      let depth = 0;
      container && depth < 12;
      depth++, container = container.parentElement
    ) {
      if (findRepostButton(container)) return container
    }
    return null
  }

  function getPrimaryPostUrl(container) {
    let fallback = null
    for (const link of container.querySelectorAll(POST_LINK_SELECTOR)) {
      if (isInsideNestedCard(link, container)) continue
      const postUrl = getPostUrl(link.getAttribute('href') || '')
      if (!postUrl) continue
      if (link.querySelector('time') || link.closest('time')) return postUrl
      if (!fallback) fallback = postUrl
    }
    return fallback
  }

  function getPostTitle(container, postUrl) {
    const username = postUrl.match(/\/@([^/]+)\/post\//)?.[1]?.toLowerCase()
    const textNodes = container.querySelectorAll('span[dir="auto"]')
    const candidates = Array.from(
      textNodes.length ? textNodes : container.querySelectorAll('div[dir="auto"]')
    )
      .filter((node) => {
        if (node.closest('a, button, [role="button"], time')) return false
        return !isInsideNestedCard(node, container)
      })
      .map((node) => {
        const copy = node.cloneNode(true)
        copy
          .querySelectorAll('button, [role="button"], [tabindex="0"]')
          .forEach((button) => button.remove())
        return copy.textContent?.replace(/\s+/g, ' ').trim() || ''
      })
      .filter(
        (text) =>
          text &&
          (!username || text.replace(/^@/, '').toLowerCase() !== username)
      )
      .sort((a, b) => b.length - a.length)

    const title = candidates[0]
    if (title) return title.length > 120 ? title.slice(0, 117) + '...' : title
    return `Threads post ${postUrl.match(/\/post\/([^/]+)/)?.[1] || ''}`.trim()
  }

  function clearDataset(el) {
    delete el.dataset.utags_link
    delete el.dataset.utags_title
    delete el.dataset.utags_type
  }

  function clearPostMarkers(container, keep) {
    for (const old of container.querySelectorAll(
      '[data-utags_type="post"][data-utags_link], ' + STALE_MARKER_SELECTOR
    )) {
      if (old === keep || isInsideNestedCard(old, container)) continue
      clearDataset(old)
    }
  }

  function setPostData(button, container, postUrl) {
    const values = {
      utags_link: postUrl,
      utags_title: getPostTitle(container, postUrl),
      utags_type: 'post',
    }
    for (const [name, value] of Object.entries(values)) {
      if (value) {
        if (button.dataset[name] !== value) button.dataset[name] = value
      } else {
        delete button.dataset[name]
      }
    }
  }

  function processPosts() {
    const processedButtons = new Set()
    const processedContainers = new Set()
    for (const link of document.querySelectorAll(POST_LINK_SELECTOR)) {
      if (!getPostUrl(link.getAttribute('href') || '')) continue

      const container = findPostContainer(link)
      if (!container || processedContainers.has(container)) continue
      processedContainers.add(container)

      const postUrl = getPrimaryPostUrl(container)
      const repostButton = findRepostButton(container)
      if (!postUrl || !repostButton || processedButtons.has(repostButton)) continue

      clearPostMarkers(container, repostButton)
      processedButtons.add(repostButton)
      setPostData(repostButton, container, postUrl)
    }
  }

  function injectStyle() {
    if (document.getElementById('utags-threads-post-style')) return
    const style = document.createElement('style')
    style.id = 'utags-threads-post-style'
    style.textContent = `
:not(#a):not(#b):not(#c) [data-utags_type="post"][data-utags_link]+.utags_ul_0,
:not(#a):not(#b):not(#c) [data-utags_type="post"][data-utags_link]+.utags_ul_1 {
  object-position: 200% 50%;
  --utags-notag-ul-disply: var(--utags-notag-ul-disply-5);
  --utags-notag-ul-height: var(--utags-notag-ul-height-5);
  --utags-notag-ul-position: var(--utags-notag-ul-position-5);
  --utags-notag-ul-top: var(--utags-notag-ul-top-5);
  --utags-notag-captain-tag-top: 0px;
  --utags-notag-captain-tag-left: -34px;
  --utags-captain-tag-background-color: var(--utags-captain-tag-background-color-overlap);
  z-index: 2;
}
:not(#a):not(#b):not(#c) article:hover [data-utags_type="post"][data-utags_link]+.utags_ul .utags_captain_tag,
:not(#a):not(#b):not(#c) [role="article"]:hover [data-utags_type="post"][data-utags_link]+.utags_ul .utags_captain_tag,
:not(#a):not(#b):not(#c) [data-pressable-container="true"]:hover [data-utags_type="post"][data-utags_link]+.utags_ul .utags_captain_tag,
:not(#a):not(#b):not(#c) [data-utags_type="post"][data-utags_link]:hover+.utags_ul .utags_captain_tag {
  opacity: 1;
  width: calc(var(--utags-captain-tag-size) + 8px) !important;
  height: calc(var(--utags-captain-tag-size) + 8px) !important;
  padding: 5px 4px 4px 5px !important;
  transition: all 0s .1s !important;
  z-index: 2;
}`
    document.documentElement.append(style)
  }

  function main() {
    injectStyle()
    processPosts()
  }

  main()

  let timer = 0
  function schedule() {
    if (timer) return
    timer = window.setTimeout(() => {
      timer = 0
      main()
    }, 300)
  }

  const observer = new MutationObserver(schedule)
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['href'],
  })

  window.addEventListener('scroll', schedule, { passive: true })
  window.addEventListener('popstate', schedule)
  window.addEventListener('hashchange', schedule)
})()
