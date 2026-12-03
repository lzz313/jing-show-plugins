// Zero-dependency behavioral tests for herdr/jing-show/main.js.
// Stubs the host-provided `gpui-kit`, `gpui-base` and `herdr` modules via
// Node's module hooks so the real Herdr View class runs under `node --test`.
import { describe, it, beforeEach, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import * as moduleApi from 'node:module'

const hostState = {
  checking: false,
  shared: new Map(),
  notifications: [],
  scrollCalls: [],
  scrollViews: new Map(),
  clicks: new Map(),
  exec: null,
}

const elements = new WeakMap()

function makeChain() {
  const element = { children: [] }
  const proxy = new Proxy(() => proxy, {
    get(_target, prop) {
      if (prop === 'then') return undefined
      if (prop === 'id') return (value) => { element.id = value; return proxy }
      if (prop === 'h') return (value) => { element.height = value; return proxy }
      if (prop === 'overflow_y_scrollbar') return () => { element.scrolls = true; return proxy }
      if (prop === 'on_size_change') return (fn) => { element.resize = fn; return proxy }
      if (prop === 'on_scroll_wheel') return (fn) => { element.wheel = fn; return proxy }
      if (prop === 'child') return (child) => {
        element.children.push(elements.get(child) ?? child)
        return proxy
      }
      if (prop === 'children') return (children) => {
        element.children.push(...children.map((child) => elements.get(child) ?? child))
        return proxy
      }
      if (prop === 'when') return (condition, fn) => condition ? fn(proxy) : proxy
      if (prop === 'track_scroll') return (handle) => {
        hostState.scrollViews.set(element.id, handle)
        return proxy
      }
      if (prop === 'on_click') return (fn) => {
        if (element.id) hostState.clicks.set(element.id, fn)
        return proxy
      }
      return () => proxy
    },
  })
  elements.set(proxy, element)
  return proxy
}

const VIRTUAL_MODULES = {
  crypto: `export const randomUUID = () => '00000000-0000-4000-8000-000000000000';`,
  'fs/promises': `export const unlink = async () => {}; export const writeFile = async () => {};`,
  path: `export const join = (...parts) => parts.join('/');`,
  'gpui-kit': `
    export class View {}
    export const div = () => globalThis.__HERDR_TEST__.makeChain();
    export const image = () => globalThis.__HERDR_TEST__.makeChain();
  `,
  'gpui-base': `
    export const v_flex = () => globalThis.__HERDR_TEST__.makeChain();
    export const h_flex = () => globalThis.__HERDR_TEST__.makeChain();
    export const TextView = { markdown: () => globalThis.__HERDR_TEST__.makeChain() };
    let nextScrollId = 1;
    export const ScrollHandle = {
      new() {
        const id = nextScrollId++;
        return {
          id,
          offset() { return { y: this.offsetY ?? 0 }; },
          viewport_size() { return { height: 200 }; },
          content_size() { return { height: this.contentHeight ?? 200 }; },
          scroll_to_item(index) {
            globalThis.__HERDR_TEST__.hostState.scrollCalls.push({ id, index });
          },
          release() { return true; },
        };
      },
    };
  `,
  herdr: `
    export const appHome = () => '/tmp';
    export const home = () => '/tmp';
    export const checking = () => globalThis.__HERDR_TEST__.hostState.checking;
    export const exec = async (...args) => globalThis.__HERDR_TEST__.hostState.exec?.(...args)
      ?? { code: 1, stdout: '', stderr: '' };
    export const focused = () => ({ tab: 'tab-1' });
    export const nextCommand = () => new Promise(() => {});
    export const notify = (msg) => globalThis.__HERDR_TEST__.hostState.notifications.push(msg);
    export const readTextFile = async () => '';
    export const shared = (key) => globalThis.__HERDR_TEST__.hostState.shared.get(key);
    export const settings = () => ({ zoom: 1 });
    export const setShared = (key, value) => {
      globalThis.__HERDR_TEST__.hostState.shared.set(key, value);
      return null;
    };
    export const theme = () => ({
      background: '#000',
      foreground: '#fff',
      terminal_foreground: '#fff',
      muted: '#aaa',
      dim: '#666',
      border: '#333',
      selected: '#222',
      hover: '#111',
      raised: '#111',
      accent: '#0af',
      accent_foreground: '#fff',
      ansi1: '#f00',
    });
  `,
}

globalThis.__HERDR_TEST__ = { hostState, makeChain }

if (typeof moduleApi.registerHooks === 'function') {
  moduleApi.registerHooks({
    resolve(specifier, context, nextResolve) {
      if (Object.hasOwn(VIRTUAL_MODULES, specifier)) {
        return { shortCircuit: true, url: `herdr-stub://${specifier}` }
      }
      return nextResolve(specifier, context)
    },
    load(url, context, nextLoad) {
      if (url.startsWith('herdr-stub://')) {
        const name = url.slice('herdr-stub://'.length)
        return {
          shortCircuit: true,
          format: 'module',
          source: VIRTUAL_MODULES[name],
        }
      }
      return nextLoad(url, context)
    },
  })
} else {
  const loaderSource = `
    const MODULES = ${JSON.stringify(VIRTUAL_MODULES)};
    export async function resolve(specifier, context, nextResolve) {
      if (Object.hasOwn(MODULES, specifier)) {
        return { shortCircuit: true, url: 'herdr-stub://' + specifier };
      }
      return nextResolve(specifier, context);
    }
    export async function load(url, context, nextLoad) {
      if (url.startsWith('herdr-stub://')) {
        const name = url.slice('herdr-stub://'.length);
        return { shortCircuit: true, format: 'module', source: MODULES[name] };
      }
      return nextLoad(url, context);
    }
  `
  moduleApi.register(`data:text/javascript;base64,${Buffer.from(loaderSource).toString('base64')}`)
}

const { default: JingShow } = await import('../herdr/jing-show/main.js')

const NOW = new Date(2026, 10, 24, 17, 0, 0).getTime()

function makeItem(id, source = 'v2ex', overrides = {}) {
  return {
    id,
    source,
    title: `Title ${id}`,
    titleZh: `标题 ${id}`,
    brief: null,
    briefZh: null,
    body: null,
    bodyZh: null,
    url: `https://example.com/${id}`,
    publishedAt: NOW - 60_000,
    metrics: {},
    extra: {},
    isHot: false,
    ...overrides,
  }
}

function makeFeed(items, overrides = {}) {
  const bySource = {}
  for (const item of items) {
    bySource[item.source] = (bySource[item.source] ?? 0) + 1
  }
  return {
    items,
    nextCursor: null,
    counts: { all: items.length, bySource },
    totals: { hot: 10, rising: 10 },
    lastUpdated: NOW,
    dataVersion: 1,
    ...overrides,
  }
}

function makeResponse(body, status = 200) {
  const text = JSON.stringify(body)
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => text,
    json: async () => JSON.parse(text),
  }
}

function makeCx() {
  let notifies = 0
  const timers = []
  const cx = {
    focus_handle() {
      return { focus() {} }
    },
    notify() {
      notifies++
    },
    stop_propagation() {},
    timer: {
      every(ms, fn) {
        timers.push({ ms, fn })
        return { cancel() {}, is_done: () => false }
      },
      after(ms, fn) {
        timers.push({ ms, fn })
        return { cancel() {}, is_done: () => false }
      },
    },
    spawn(fn) {
      let done = false
      Promise.resolve()
        .then(() => fn(cx))
        .catch(() => {})
        .finally(() => {
          done = true
        })
      return { cancel() {}, is_done: () => done }
    },
    async flush(rounds = 20) {
      for (let i = 0; i < rounds; i++) {
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
    get notifies() {
      return notifies
    },
    timers,
  }
  return cx
}

let originalFetch

beforeEach(() => {
  originalFetch = globalThis.fetch
  hostState.checking = false
  hostState.shared.clear()
  hostState.notifications.length = 0
  hostState.scrollCalls.length = 0
  hostState.scrollViews.clear()
  hostState.clicks.clear()
  hostState.exec = null
})

afterEach(() => {
  globalThis.fetch = originalFetch
})

it('shows the upgrade button only after detecting a new release and installs on confirmation', async () => {
  const mod = new JingShow()
  const cx = makeCx()
  globalThis.fetch = async () => makeResponse(makeFeed([]))
  const calls = []
  let available = null
  hostState.exec = (program, args, options) => {
    calls.push([program, args, options.on])
    const data = args[3] === 'check' ? { current: '0.5.0', available } : { version: '0.6.0' }
    return { code: 0, stdout: JSON.stringify(data) }
  }
  const helper = ['/tmp/mods/jing-show/update.py', '--app-home', '/tmp']
  const checkCall = ['python3', [...helper, 'check'], null]

  mod.init({}, cx)
  mod.render(cx)
  assert.equal(hostState.clicks.has('jing-upgrade'), false)
  await cx.flush()
  mod.render(cx)
  assert.deepEqual(calls, [checkCall])
  assert.equal(hostState.clicks.has('jing-upgrade'), false)
  assert.equal(mod.upgrade, null)

  available = { version: '0.6.0', commit: 'a'.repeat(40) }
  cx.timers.find(({ ms }) => ms === 60 * 60_000).fn(cx)
  await cx.flush()
  assert.deepEqual(calls, [checkCall, checkCall])
  assert.equal(mod.upgrade, null)
  mod.render(cx)

  const check = hostState.clicks.get('jing-upgrade')
  check({}, cx)
  check({}, cx)
  await cx.flush()
  assert.deepEqual(calls, [checkCall, checkCall, checkCall])
  assert.equal(mod.upgrade.text, '当前 v0.5.0')
  assert.deepEqual(mod.upgrade.available, available)

  mod.render(cx)
  hostState.clicks.get('jing-upgrade-install')({}, cx)
  await cx.flush()
  assert.deepEqual(calls[3], ['python3', [...helper, 'install', available.version, available.commit], null])
  assert.match(mod.upgrade.text, /已安装 v0\.6\.0/)
  hostState.clicks.clear()
  mod.render(cx)
  assert.equal(hostState.clicks.has('jing-upgrade'), false)
})

it('loads the selected reply count on demand again after closing', async () => {
  const mod = new JingShow()
  const cx = makeCx()
  hostState.checking = true
  mod.init({}, cx)
  const item = { id: 'hn:10', replyLabel: '2 评论' }
  let calls = 0
  globalThis.fetch = async (url, init) => {
    assert.equal(url, 'https://jing.show/api/context/hn%3A10?part=replies')
    assert.equal(init.cache, 'no-store')
    return makeResponse({ parts: [{
      kind: 'json', content: JSON.stringify({ comments: [{ author: 'reader', content: `reply ${++calls}` }] }),
    }] })
  }
  mod.toggleReplies(item, cx)
  await cx.flush()
  assert.equal(mod.replyPanel.data.replies[0].text, 'reply 1')
  mod.toggleReplies(item, cx)
  assert.equal(mod.replyPanel, null)
  mod.toggleReplies(item, cx)
  await cx.flush()
  assert.equal(mod.replyPanel.data.replies[0].text, 'reply 2')
})

it('scrolls replies in place without moving or paging the feed', async () => {
  const mod = new JingShow()
  const cx = makeCx()
  hostState.checking = true
  mod.init({}, cx)
  mod.items = [
    makeItem('first', 'v2ex'),
    makeItem('discussion', 'v2ex', { replyLabel: '45 回复' }),
    makeItem('following', 'v2ex'),
  ]
  globalThis.fetch = async () => makeResponse({ parts: [{
    kind: 'json',
    content: JSON.stringify({ replies: Array.from({ length: 45 }, () => ({ content: 'A reply' })) }),
  }] })

  const listId = 'jing-list-latest'
  const renderFeed = () => {
    hostState.scrollViews.clear()
    hostState.clicks.clear()
    return elements.get(mod.render(cx)).children.find((element) => element.id === listId)
  }
  const replyViewport = (list) => {
    const card = list.children.find((element) => element.id === 'jing-item-discussion')
    const block = card.children.find((element) => element.id === 'jing-reply-block-discussion')
    return block?.children.find((element) => element.id === 'jing-reply-scroll-discussion')
  }
  const replyList = (list) => replyViewport(list)?.children[0]
  renderFeed()
  const feedScroll = hostState.scrollViews.get(listId)
  assert.ok(feedScroll)
  hostState.scrollCalls.length = 0
  hostState.clicks.get('jing-replies-discussion')({}, cx)
  const loading = replyList(renderFeed())
  assert.ok(loading.scrolls && loading.height > 0)
  assert.ok(hostState.clicks.has('jing-reply-close'))
  assert.equal(hostState.scrollViews.get(listId), feedScroll)
  const replyScroll = hostState.scrollViews.get('jing-reply-list-discussion')
  assert.ok(replyScroll && replyScroll !== feedScroll)
  assert.deepEqual(hostState.scrollCalls, [{ id: replyScroll.id, index: 0 }])
  hostState.scrollCalls.length = 0

  await cx.flush()
  const loadedFeed = renderFeed()
  const loaded = replyList(loadedFeed)
  assert.equal(loaded.height, loading.height)
  for (const reply of loaded.children.slice(0, 20)) reply.resize({ height: 32 })
  replyScroll.offsetY = 120
  replyScroll.contentHeight = 832
  mod.key({ key: 'j', key_char: 'J', modifiers: { shift: true } }, cx)
  mod.key({ key: 'k', modifiers: { shift: true } }, cx)
  assert.deepEqual(hostState.scrollCalls, [
    { id: replyScroll.id, index: 8 },
    { id: replyScroll.id, index: 2 },
  ])

  let wheelStopped = false
  replyViewport(loadedFeed).wheel({}, { stop_propagation: () => { wheelStopped = true } })
  assert.equal(wheelStopped, true)

  replyScroll.offsetY = 632
  mod.key({ key: 'j', modifiers: { shift: true } }, cx)
  assert.equal(mod.replyPanel.visible, 40)
  assert.deepEqual(hostState.scrollCalls.at(-1), { id: replyScroll.id, index: 20 })
  hostState.scrollCalls.length = 0
  renderFeed()
  hostState.clicks.get('jing-reply-more')({}, cx)
  assert.equal(mod.replyPanel.visible, 60)
  const feed = renderFeed()
  assert.equal(replyList(feed).height, loading.height)
  assert.deepEqual(feed.children.map(({ id }) => id), ['jing-item-first', 'jing-item-discussion', 'jing-item-following'])
  assert.deepEqual(hostState.scrollCalls, [])
  assert.equal(mod.selected, 0)

  mod.key({ key: 'j' }, cx)
  assert.equal(mod.selected, 1)
  mod.key({ key: 'escape' }, cx)
  assert.equal(mod.replyPanel, null)
  mod.key({ key: 'j', modifiers: { shift: true } }, cx)
  assert.equal(mod.selected, 1)
  assert.equal(replyList(renderFeed()), undefined)
  assert.equal(hostState.scrollViews.get(listId), feedScroll)
  assert.deepEqual(hostState.scrollCalls, [{ id: feedScroll.id, index: 1 }])
})

describe('Herdr JingShow mod: auto-fill and tab preloading', () => {
  it('auto-loads the next page when switching source yields too few items', async () => {
    const calls = []
    const allItems = Array.from({ length: 20 }, (_, i) =>
      makeItem(`all-${i}`, i < 2 ? 'hn' : 'x'),
    )
    const hnPage1 = [makeItem('hn-1', 'hn'), makeItem('hn-2', 'hn')]
    const hnPage2 = Array.from({ length: 18 }, (_, i) => makeItem(`hn-p2-${i}`, 'hn'))

    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      const source = parsed.searchParams.get('source')
      const cursor = parsed.searchParams.get('cursor')
      if (view === 'latest' && source === 'all') {
        return makeResponse(makeFeed(allItems, { nextCursor: 'all-c2' }))
      }
      if (view === 'latest' && source === 'hn') {
        return cursor
          ? makeResponse(makeFeed(hnPage2, { nextCursor: 'hn-c3' }))
          : makeResponse(makeFeed(hnPage1, { nextCursor: 'hn-c2' }))
      }
      return makeResponse(makeFeed([makeItem(`${view}-${source}-1`, source === 'all' ? 'x' : source)]))
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    await cx.flush()

    mod.selectSource('hn', cx)
    // Immediate preview from cached latest:all avoids a blank screen while scoped page 1 loads.
    assert.equal(mod.items.length, 2)
    await cx.flush()

    assert.equal(mod.source, 'hn')
    assert.equal(mod.items.length, 20)
    assert.equal(mod.nextCursor, 'hn-c3')
    assert.ok(
      calls.some(
        (u) =>
          u.searchParams.get('view') === 'latest' &&
          u.searchParams.get('source') === 'hn' &&
          u.searchParams.get('cursor') === 'hn-c2',
      ),
      'should automatically request the next cursor page for the short source',
    )
  })

  it('auto-loads the next page when switching tab to a short latest view and respects AUTO_FILL_MAX_PAGES', async () => {
    const calls = []
    let page = 0
    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      const source = parsed.searchParams.get('source')
      const cursor = parsed.searchParams.get('cursor')
      if (view === 'hot' && source === 'github') {
        return makeResponse(makeFeed([makeItem('gh-hot-1', 'github')]))
      }
      if (view === 'rising' && source === 'github') {
        return makeResponse(makeFeed([makeItem('gh-rising-1', 'github')]))
      }
      if (view === 'latest' && source === 'github') {
        page++
        return makeResponse(
          makeFeed([makeItem(`gh-l-${cursor ?? 'p1'}`, 'github')], {
            nextCursor: `c-${page + 1}`,
          }),
        )
      }
      return makeResponse(makeFeed([]))
    }

    hostState.shared.set('jing-show.session', { view: 'hot', source: 'github', selectedId: null })
    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    await cx.flush()

    // Background preload of latest:github already fetched page 1 + 3 auto-fill pages (4 total).
    mod.setView('latest', cx)
    assert.equal(mod.loading, false)
    assert.equal(mod.items.length, 4)

    const latestCalls = calls.filter(
      (u) => u.searchParams.get('view') === 'latest' && u.searchParams.get('source') === 'github',
    )
    assert.equal(latestCalls.length, 4, 'page 1 plus AUTO_FILL_MAX_PAGES (3) follow-up pages')
  })

  it('preloads sibling tabs in background for 0ms synchronous switching and preserves state', async () => {
    const calls = []
    const latestItems = Array.from({ length: 20 }, (_, i) => makeItem(`l-${i}`, 'v2ex'))
    const hotItems = Array.from({ length: 15 }, (_, i) => makeItem(`h-${i}`, 'hn'))
    const risingItems = Array.from({ length: 15 }, (_, i) => makeItem(`r-${i}`, 'x'))

    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      if (view === 'hot') return makeResponse(makeFeed(hotItems))
      if (view === 'rising') return makeResponse(makeFeed(risingItems))
      return makeResponse(makeFeed(latestItems, { nextCursor: 'l-c2' }))
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    await cx.flush()

    // Initial load fetched latest and preloaded hot + rising.
    assert.equal(calls.length, 3)
    mod.render(cx)

    // Move selection in latest, then switch to hot -> rising -> back to latest.
    mod.move(3, cx)
    assert.equal(mod.selected, 3)

    mod.setView('hot', cx)
    assert.equal(mod.loading, false, 'preloaded hot tab renders synchronously without loading state')
    assert.equal(mod.items[0].id, 'h-0')
    assert.equal(calls.length, 3, 'no extra network call on preloaded tab switch')
    mod.render(cx)

    mod.setView('rising', cx)
    assert.equal(mod.loading, false)
    assert.equal(mod.items[0].id, 'r-0')
    assert.equal(calls.length, 3)
    mod.render(cx)

    mod.setView('latest', cx)
    assert.equal(mod.loading, false)
    assert.equal(mod.items[0].id, 'l-0')
    assert.equal(mod.selected, 3, 'restores previous selection in latest')
    assert.equal(calls.length, 3)

    // Each tab owns an independent ScrollHandle.
    assert.notEqual(mod.scrolls.latest.id, mod.scrolls.hot.id)
    assert.notEqual(mod.scrolls.hot.id, mod.scrolls.rising.id)
  })

  it('deduplicates an in-flight background preload when the user switches to that tab early', async () => {
    let resolveHot
    const calls = []
    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      if (view === 'hot') {
        await new Promise((resolve) => {
          resolveHot = resolve
        })
        return makeResponse(makeFeed([makeItem('hot-1', 'hn')]))
      }
      return makeResponse(makeFeed(Array.from({ length: 20 }, (_, i) => makeItem(`${view}-${i}`, 'v2ex'))))
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    // Wait until latest resolves and background preload for hot starts.
    for (let i = 0; i < 20 && !resolveHot; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(resolveHot, 'background preload for hot should be in flight')

    // Switch to hot BEFORE preload completes: must share the in-flight request.
    mod.setView('hot', cx)
    const hotCalls = calls.filter((u) => u.searchParams.get('view') === 'hot')
    assert.equal(hotCalls.length, 1, 'should reuse the in-flight preload promise')

    resolveHot()
    await cx.flush()
    assert.equal(mod.view, 'hot')
    assert.equal(mod.items[0].id, 'hot-1')
    assert.equal(mod.loading, false)
  })

  it('uses stale-while-revalidate when a higher dataVersion arrives and caches legitimately empty views', async () => {
    let version = 1
    const calls = []
    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      if (view === 'hot') {
        return makeResponse(
          makeFeed(version === 1 ? [makeItem('hot-v1', 'hn')] : [makeItem('hot-v2', 'hn')], {
            dataVersion: version,
            lastUpdated: NOW + version * 1000,
          }),
        )
      }
      if (view === 'rising') {
        // Legitimately empty view (e.g. a source with no rising items).
        return makeResponse(makeFeed([], { dataVersion: version, lastUpdated: NOW + version * 1000 }))
      }
      return makeResponse(
        makeFeed(
          Array.from({ length: 20 }, (_, i) => makeItem(`l-v${version}-${i}`, 'v2ex')),
          { dataVersion: version, lastUpdated: NOW + version * 1000 },
        ),
      )
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    await cx.flush()

    // Legitimately empty rising view hits cache directly without refetching.
    const countBeforeRising = calls.length
    mod.setView('rising', cx)
    assert.equal(mod.items.length, 0)
    assert.equal(mod.loading, false)
    assert.equal(calls.length, countBeforeRising)

    // Back to latest, force manual refresh with newer dataVersion = 2.
    mod.setView('latest', cx)
    version = 2
    mod.fetch(cx, { quiet: false, force: true })
    await cx.flush()
    assert.equal(mod.dataVersion, 2)

    // Simulate a stale cached hot entry (v1) to verify SWR shows old items immediately without blanking.
    mod.feedCache.set('hot:all', {
      view: 'hot',
      source: 'all',
      items: [makeItem('hot-v1', 'hn')],
      pageCounts: { all: 1, bySource: { hn: 1 } },
      nextCursor: null,
      lastUpdated: NOW + 1000,
      dataVersion: 1,
      fetchedAt: Date.now(),
      selectedId: null,
      truncated: false,
    })

    mod.setView('hot', cx)
    assert.equal(mod.items[0].id, 'hot-v1', 'SWR renders stale cached items immediately')
    assert.equal(mod.loading, true, 'quiet revalidation runs in background')
    await cx.flush()
    assert.equal(mod.items[0].id, 'hot-v2', 'revalidation updates to the new revision')
    assert.equal(mod.loading, false)
  })

  it('prevents late responses from an old tab from corrupting the active tab', async () => {
    let resolvePage2
    const calls = []
    globalThis.fetch = async (url) => {
      const parsed = new URL(url)
      calls.push(parsed)
      const view = parsed.searchParams.get('view')
      const cursor = parsed.searchParams.get('cursor')
      if (view === 'latest' && cursor) {
        await new Promise((resolve) => {
          resolvePage2 = resolve
        })
        return makeResponse(makeFeed([makeItem('late-latest-item', 'v2ex')]))
      }
      if (view === 'hot') {
        return makeResponse(makeFeed([makeItem('hot-only', 'hn')]))
      }
      if (view === 'rising') {
        return makeResponse(makeFeed([makeItem('rising-only', 'x')]))
      }
      return makeResponse(
        makeFeed(Array.from({ length: 20 }, (_, i) => makeItem(`l-${i}`, 'v2ex')), {
          nextCursor: 'c-2',
        }),
      )
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    await cx.flush()

    // Start loadMore on latest, then switch to cached hot BEFORE page 2 resolves.
    mod.loadMore(cx)
    for (let i = 0; i < 20 && !resolvePage2; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
    assert.ok(resolvePage2)

    mod.setView('hot', cx)
    assert.equal(mod.items[0].id, 'hot-only')

    resolvePage2()
    await cx.flush()
    assert.equal(mod.view, 'hot')
    assert.deepEqual(mod.items.map((item) => item.id), ['hot-only'])
  })

  it('never starts network requests or prefetches when checking() is true', async () => {
    hostState.checking = true
    let calls = 0
    globalThis.fetch = async () => {
      calls++
      return makeResponse(makeFeed([]))
    }

    const cx = makeCx()
    const mod = new JingShow()
    mod.init({}, cx)
    mod.render(cx)
    await cx.flush()

    assert.equal(calls, 0)
    assert.equal(cx.timers.length, 0)
  })
})
