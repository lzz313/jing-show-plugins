// A small tab-bar button for jing.show, mounted beside Herdr's own `tabs` block.
//
// The block stays shown in every layout that mounts it, so <mod>.<command> is
// delivered even while the jing.show pane is closed: Ctrl+Shift+J can reopen
// it. Closing removes the pane; reopening splits a new copy beside the pane it
// last sat next to, at the size the reader had dragged it to. The neighbour and
// side are kept per tab: pane ids change when the app restarts, while tab ids
// survive. The item being read and the size live in keys the pane itself writes.
//
// One case needs more than a split: a jing pane that spanned the whole height
// (or width) of the tab was a sibling of a container with several panes, and
// pane.split only nests inside the pane it starts from. The runtime tree has no
// "split this container" command, so the rebuild parks the container's other
// terminals (they keep running), collapses it to its first pane, splits and
// swaps there, then keeps the parked terminals back in order. Everything is
// checked before the first park; a non-simple tree falls back to a plain split.
import { View, image } from "gpui-kit";
import { h_flex } from "gpui-base";
import { spaces, panes, run, theme, shared, setShared, focused, checking, nextCommand, notify } from "herdr";

const JING_SIZE_KEY = "jing-show.size";
const JING_POS_KEY = "jing-show.position";
// layout.resize sizes the pane slot; the mod reports its content box, which
// leaves out the pane border (1 px each side) and, when stacked, the header.
const PANE_CHROME_W = 2;
const PANE_CHROME_H = 32;

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
// The mod shell has no setTimeout; a task's cx can schedule a timer.
const sleep = (cx, ms) => new Promise(resolve => cx.timer.after(ms, () => resolve()));

// Poll a snapshot-taking function; no new state or events are needed.
const waitFor = async (cx, fn, timeout, interval = 40) => {
  const end = Date.now() + timeout;
  for (;;) {
    const value = fn();
    if (value) return value;
    if (Date.now() >= end) return null;
    await sleep(cx, interval);
  }
};

export default class JingToggle extends View {
  init(_props, cx) {
    this.lastToggle = 0;
    this.closing = null;
    this.opening = false;
    this.shown = null;

    // `herdr-app check` runs init for real: render one frame, but do not wait
    // for a command no window will send.
    if (checking()) return;
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "toggle-jing-show") {
          this.toggleJing(cx);
          cx.notify();
        }
      }
    });
    // A block mod is not re-rendered when panes come and go the way the tabs
    // mod is, so poll the one bit the button paints.
    cx.timer.every(1000, (cx) => this.refresh(cx));
  }

  currentTabId() {
    return focused()?.tab ?? spaces().find(s => s.active)?.tabs.find(tab => tab.active)?.id;
  }

  hasJing() {
    const tabId = this.currentTabId();
    return Boolean(tabId && panes().some(p => p.mod === "jing-show" && p.tab === tabId));
  }

  refresh(cx) {
    const on = this.opening || this.hasJing();
    if (on !== this.shown) {
      this.shown = on;
      cx.notify();
    }
  }

  // Tab-bar button and Ctrl+Shift+J share this: close the jing.show pane in
  // this tab (the focused one first), else split one in beside the pane it
  // last sat next to — or the focused pane the first time. Panes in other
  // tabs are never touched.
  toggleJing(cx) {
    const now = Date.now();
    if (now - this.lastToggle < 250) return;
    if (this.opening) return;
    this.lastToggle = now;

    const tabId = this.currentTabId();
    if (!tabId) {
      notify({ title: "jing.show", body: "当前没有活动的标签页", level: "warning" });
      return;
    }

    const inTab = panes().filter(p => p.tab === tabId);
    const jingPanes = inTab.filter(p => p.mod === "jing-show");
    if (jingPanes.length) {
      if (this.closing) return;
      const focusedId = focused()?.pane;
      const pane = jingPanes.find(p => p.pane === focusedId)
        ?? jingPanes.find(p => p.focused)
        ?? jingPanes[0];
      this.closeJing(cx, tabId, pane);
      return;
    }
    this.openJing(cx, tabId);
  }

  // Closed panes' places by tab. Keyed by tab, not pane: pane ids change when
  // the app restarts, while tab ids survive. Dead tabs are dropped.
  positionPlaces() {
    const value = shared(JING_POS_KEY);
    const places = value && typeof value === "object" && !Array.isArray(value) ? { ...value } : {};
    const tabs = new Set(spaces().flatMap(s => s.tabs ?? []).map(t => t.id));
    for (const id of Object.keys(places)) {
      if (!tabs.has(id)) delete places[id];
    }
    return places;
  }

  // Split a new copy in beside the pane it last sat next to (the focused pane
  // the first time), then give it the size the reader had dragged it to. Read
  // the size before the split: the new pane reports its default half size as
  // soon as it renders, and that must not replace the remembered one.
  openJing(cx, tabId) {
    const saved = this.positionPlaces()[tabId];
    if (this.canRebuild(tabId, saved)) {
      this.opening = true;
      // A click handler's cx expires when its dispatch returns; a timer's is
      // valid, so spawn the async rebuild from one.
      cx.timer.after(0, (cx) => {
        cx.spawn(async (cx) => {
          let outcome = "failed";
          try {
            outcome = await this.rebuildJing(cx, tabId, saved);
          } catch (error) {
            notify({
              title: "jing.show",
              body: `还原分栏失败：${error?.message ?? error}`,
              level: "error",
            });
          }
          if (outcome === "fallback") this.splitJing(cx, tabId, saved);
          // Keep the button lit until the split/fallback pane has rendered;
          // the poll then takes over.
          if (outcome === "fallback") cx.timer.after(800, () => { this.opening = false; });
          else this.opening = false;
          cx.notify();
        });
      });
      return;
    }
    this.splitJing(cx, tabId, saved);
  }

  // Whether the remembered place is the shape pane.split cannot rebuild: the
  // pane spanned one whole axis, so its container is on the other one, and that
  // container has at least two terminal panes. Mod panes and nested trees are
  // left to the ordinary split.
  canRebuild(tabId, saved) {
    if (!saved?.full) return false;
    const sideOk = saved.full === "height"
      ? saved.side === "left" || saved.side === "right"
      : saved.full === "width"
        ? saved.side === "top" || saved.side === "bottom"
        : false;
    if (!sideOk) return false;
    const others = panes().filter(p => p.tab === tabId && p.mod !== "jing-show");
    return others.length >= 2 && others.every(p => p.terminal && !p.mod);
  }

  splitJing(cx, tabId, saved) {
    const inTab = panes().filter(p => p.tab === tabId);
    const focusedId = focused()?.pane;
    const savedTarget = typeof saved?.targetId === "string"
      ? inTab.find(p => p.pane === saved.targetId)
      : null;
    const target = savedTarget
      ?? inTab.find(p => p.pane === focusedId)
      ?? inTab.find(p => p.focused)
      ?? inTab[0];
    if (!target) {
      notify({ title: "jing.show", body: "当前标签页没有可拆分的 pane", level: "warning" });
      return;
    }
    const side = ["left", "right", "top", "bottom"].includes(saved?.side) ? saved.side : "right";
    const size = Number.isFinite(saved?.width) && Number.isFinite(saved?.height)
      ? saved
      : shared(JING_SIZE_KEY);
    run("pane.split", {
      direction: side === "left" || side === "right" ? "right" : "down",
      pane: target.pane,
      mod: "jing-show",
    });
    this.restoreJingPlace(cx, tabId, target.pane, side, size);
  }

  // Rebuild a full-extent sibling. The tab's other panes are a simple stack
  // (jing full height) or row (full width); the first is the anchor. Split the
  // anchor toward jing's side while it is still nested in the container, move
  // a left/top place across with no visible stop on the wrong side, size jing,
  // then park the other terminals: the container collapses around that split,
  // so the anchor never fills the whole tab alone and the widths do not jump
  // back and forth. Keep the parked terminals back in order and restore the
  // size. Returns "fallback" only before the split; after that, any failure
  // closes the new jing pane and reattaches the parked terminals.
  async rebuildJing(cx, tabId, saved) {
    const vertical = saved.full === "height";
    const place = vertical ? "down" : "right";
    const before = focused()?.pane ?? null;

    // The walk changes only focus, so any failure there can still fall back
    // safely; once the split exists, it must not add another jing pane.
    let order = null;
    try {
      order = await this.containerOrder(cx, tabId, vertical, saved);
    } catch {
      order = null;
    }
    if (!order) {
      if (before && panes().some(p => p.pane === before)) run("pane.focus", { pane: before });
      return "fallback";
    }

    const raw = vertical ? saved.width : saved.height;
    const px = Number.isFinite(raw)
      ? Math.round(clamp(raw + (vertical ? PANE_CHROME_W : PANE_CHROME_H), 160, 2400))
      : null;
    const resize = () => {
      const on = panes().find(p => p.tab === tabId && p.mod === "jing-show");
      if (!on) return;
      if (px !== null) run("layout.resize", { id: on.pane, px });
      run("layout.resize", { id: order[0].pane, weight: 1 });
    };

    // Split beside the first pane first. pane.split nests inside the pane's
    // slot; parking the rest of the container then collapses the container to
    // this split, which fills the tab. The first terminal stays beside jing the
    // whole time instead of filling the tab alone while the others are gone.
    run("pane.split", {
      direction: vertical ? "right" : "down",
      pane: order[0].pane,
      mod: "jing-show",
    });

    const jing = await waitFor(
      cx,
      () => panes().find(p => p.tab === tabId && p.mod === "jing-show"),
      2500,
      4,
    );
    if (!jing) {
      // Nothing is parked yet. A late split is harmless; the next toggle sees
      // the pane and closes it. Do not add another one here.
      this.rebuildFailed();
      return "failed";
    }

    // A left/top place needs jing on the other side of the anchor. pane.split
    // can only add right/down, so swap it across as soon as its id exists —
    // before the park or the focus move. The app creates the mod pane
    // asynchronously, so a swap sent with the split itself has nothing to swap
    // yet; the pane snapshot lands about one frame after the split, so this is
    // the earliest reliable point. Size it in the same batch: the swap hands
    // jing the anchor's wide slot, and that wide state should not be shown.
    if (saved.side === "left" || saved.side === "top") {
      run("pane.swap", { pane: jing.pane, target: order[0].pane });
      resize();
    }

    // Keep the anchor focused so parking and the first keep do not flash the
    // pane headers.
    run("pane.focus", { pane: order[0].pane });
    await sleep(cx, 45);

    // Sizing before the collapse keeps the widths from jumping afterwards.
    resize();
    await sleep(cx, 120);

    // Terminals currently parked (without a pane). Every rollback reattaches
    // these; a terminal leaves the list as soon as keepPane finds its pane.
    const pending = [];
    let anchor = order[0].pane;
    try {
      for (const pane of order.slice(1)) {
        run("terminal.park", { terminal: pane.terminal });
        pending.push(pane);
        const gone = await waitFor(
          cx,
          () => (!panes().some(p => p.tab === tabId && p.terminal === pane.terminal) ? true : null),
          2500,
        );
        if (!gone) {
          pending.pop();
          await this.abortRebuild(cx, tabId, jing, anchor, pending, place);
          return "failed";
        }
      }

      const rest = panes().filter(p => p.tab === tabId);
      if (rest.length !== 2
        || !rest.some(p => p.pane === order[0].pane)
        || !rest.some(p => p.pane === jing.pane)) {
        await this.abortRebuild(cx, tabId, jing, anchor, pending, place);
        return "failed";
      }

      if (focused()?.pane !== anchor) {
        run("pane.focus", { pane: anchor });
        await sleep(cx, 45);
      }

      for (let i = 1; i < order.length; i++) {
        const kept = await this.keepPane(cx, tabId, anchor, order[i].terminal, place);
        if (!kept) {
          await this.abortRebuild(cx, tabId, jing, anchor, pending, place);
          return "failed";
        }
        anchor = kept.pane;
        const index = pending.findIndex(p => p.pane === order[i].pane);
        if (index >= 0) pending.splice(index, 1);
      }
    } catch (error) {
      await this.abortRebuild(cx, tabId, jing, anchor, pending, place);
      return "failed";
    }

    resize();
    cx.timer.after(180, () => resize());
    await sleep(cx, 60);
    const shown = panes().find(p => p.tab === tabId && p.mod === "jing-show");
    if (shown) {
      run("pane.focus", { pane: shown.pane });
      run("jing-show.focus");
    }
    return "done";
  }

  // A failed rebuild must not leave terminals without panes. Reattach the
  // pending ones under the anchor, then close the jing pane that was just
  // created; that collapses the partial split back to the container.
  async abortRebuild(cx, tabId, jing, anchor, pending, place) {
    if (pending.length) await this.restoreParked(cx, tabId, anchor, pending, place);
    if (jing) {
      run("pane.close", { pane: jing.pane });
      await sleep(cx, 80);
    }
    this.rebuildFailed();
  }

  // Read the container's pane order by walking focus from one end to the
  // other. The runtime tree cannot be queried, so a nested tree, a mod pane or
  // a walk that does not cover every other pane of the tab returns null and
  // the caller falls back to a plain split.
  async containerOrder(cx, tabId, vertical, saved) {
    const others = panes().filter(p => p.tab === tabId && p.mod !== "jing-show");
    if (others.length < 2 || others.some(p => !p.terminal || p.mod)) return null;
    const byId = new Map(others.map(p => [p.pane, p]));
    const start = byId.get(saved?.targetId) ?? others[0];
    const back = vertical ? "up" : "left";
    const forth = vertical ? "down" : "right";

    const focus = async (pane) => {
      run("pane.focus", { pane });
      await sleep(cx, 45);
    };
    const step = async (direction, seen) => {
      run("pane.go", { direction });
      await sleep(cx, 45);
      const id = focused()?.pane ?? null;
      const pane = id ? byId.get(id) : null;
      // The same pane (an edge), a pane outside this tab, or one already
      // visited ends the walk.
      if (!pane || seen.has(pane.pane)) return null;
      seen.add(pane.pane);
      return pane;
    };

    // The common case is two stacked/side-by-side terminals. One step toward
    // either end names the order, without the focus dance of the full walk.
    if (others.length === 2) {
      const other = others.find(p => p.pane !== start.pane);
      await focus(start.pane);
      const backward = await step(back, new Set([start.pane]));
      if (backward?.pane === other.pane) return [other, start];
      if (!backward) {
        const forward = await step(forth, new Set([start.pane]));
        if (forward?.pane === other.pane) return [start, other];
      }
      return null;
    }

    await focus(start.pane);
    let edge = start;
    const seen = new Set([start.pane]);
    for (let i = 0; i < others.length; i++) {
      const next = await step(back, seen);
      if (!next) break;
      edge = next;
    }

    const order = [edge];
    const visited = new Set([edge.pane]);
    let last = edge;
    for (let i = 1; i < others.length; i++) {
      const next = await step(forth, visited);
      if (!next) break;
      order.push(next);
      last = next;
    }
    if (order.length !== others.length || !others.every(p => visited.has(p.pane))) return null;

    // Both ends must really be ends: one more step outward must not land on
    // another pane of the container.
    await focus(order[0].pane);
    if (await step(back, new Set([order[0].pane]))) return null;
    await focus(last.pane);
    if (await step(forth, new Set([last.pane]))) return null;
    return order;
  }

  async keepPane(cx, tabId, anchor, terminal, place) {
    // A keep focuses the pane it creates, which is the next anchor; only the
    // first keep has to move focus back to the container.
    if (focused()?.pane !== anchor) {
      run("pane.focus", { pane: anchor });
      await sleep(cx, 45);
    }
    run("terminal.keep", { terminal, place });
    const pane = await waitFor(
      cx,
      () => panes().find(p => p.tab === tabId && p.terminal === terminal),
      3000,
    );
    if (pane) await sleep(cx, 60);
    return pane;
  }

  async restoreParked(cx, tabId, anchor, parked, place) {
    let at = anchor;
    const failed = [];
    for (const pane of parked) {
      const kept = await this.keepPane(cx, tabId, at, pane.terminal, place);
      if (kept) at = kept.pane;
      else failed.push(pane.terminal);
    }
    if (failed.length) {
      notify({
        title: "jing.show",
        body: `这些终端未能放回：${failed.join("、")}；可在 Herdr 里重新 keep。`,
        level: "error",
      });
    }
  }

  rebuildFailed() {
    notify({
      title: "jing.show",
      body: "没能还原原来的分栏；终端已尽量放回。",
      level: "warning",
    });
  }

  // Close the pane, remembering its place first. A tab switch does not fire
  // on_size_change, so the last size report may be another tab's copy: render
  // this one and take its size before the close.
  closeJing(cx, tabId, jing) {
    this.closing = jing.pane;
    run("jing-show.measure");
    cx.timer.after(120, (cx) => {
      if (!panes().find(p => p.pane === jing.pane && p.tab === tabId)) {
        this.closing = null;
        return;
      }
      this.probeAndClose(cx, tabId, jing);
    });
  }

  // The pane list can put a pane from the row above next to this one, and a
  // pane beside a wide neighbour is nearly square, so neither the list order
  // nor the pane's shape alone says which side it was split on. Stepping the
  // keyboard focus one way names the pane actually there. All four directions
  // are probed (edge-first, in the pane's shape order): an empty axis is what
  // marks the pane as spanning the tab's full height or width, the case a
  // plain split cannot restore. Focus comes back, then the pane closes.
  probeAndClose(cx, tabId, jing) {
    const before = focused()?.pane ?? null;
    const size = shared(JING_SIZE_KEY);
    let horizontalFirst;
    if (typeof size?.width === "number" && typeof size?.height === "number") {
      if (size.height >= size.width * 1.6) horizontalFirst = true;
      else if (size.width >= size.height * 1.6) horizontalFirst = false;
    }
    const directions = horizontalFirst === false
      ? ["up", "down", "left", "right"]
      : ["left", "right", "up", "down"];
    const around = {};
    let i = 0;
    // A timer callback's cx is the only one valid inside it: a click handler's
    // cx expires when its dispatch returns (a shortcut's task cx does not).
    const step = (cx) => {
      if (i >= directions.length) {
        if (before) run("pane.focus", { pane: before });
        this.saveJingPlace(tabId, jing, around);
        this.closing = null;
        run("pane.close", { pane: jing.pane });
        return;
      }
      const direction = directions[i++];
      run("pane.focus", { pane: jing.pane });
      cx.timer.after(40, (cx) => {
        run("pane.go", { direction });
        cx.timer.after(40, (cx) => {
          const id = focused()?.pane ?? null;
          // pane.go can land outside the tab; only a pane of this tab is a
          // neighbour of this pane.
          around[direction] = id && panes().some(p => p.pane === id && p.tab === tabId)
            ? id
            : null;
          step(cx);
        });
      });
    };
    step(cx);
  }

  // The probes name the pane on each side of the one closing. The remembered
  // side picks between two neighbours on the chosen axis; the pane's shape
  // picks that axis, and an axis with no neighbour falls back to the other.
  saveJingPlace(tabId, jing, around) {
    const neighbor = (id) => (typeof id === "string" && id !== jing.pane ? id : null);
    const left = neighbor(around.left);
    const right = neighbor(around.right);
    const up = neighbor(around.up);
    const down = neighbor(around.down);
    // No neighbour on one axis means the pane spanned the tab's full height
    // ("height", a sibling left/right) or full width ("width", above/below).
    // Neighbours on neither or both axes are an ordinary split.
    const hasHorizontal = Boolean(left || right);
    const hasVertical = Boolean(up || down);
    const full = hasHorizontal !== hasVertical
      ? (hasHorizontal ? "height" : "width")
      : null;
    const last = this.positionPlaces()[tabId]?.side;
    const previous = ["left", "right", "top", "bottom"].includes(last) ? last : null;

    const horizontal = () => {
      if (left && right) return previous === "left" ? ["left", right] : ["right", left];
      if (left) return ["right", left];
      if (right) return ["left", right];
      return null;
    };
    const vertical = () => {
      if (up && down) return previous === "top" ? ["top", down] : ["bottom", up];
      if (up) return ["bottom", up];
      if (down) return ["top", down];
      return null;
    };

    const size = shared(JING_SIZE_KEY);
    let horizontalFirst;
    if (typeof size?.width === "number" && typeof size?.height === "number") {
      if (size.height >= size.width * 1.6) horizontalFirst = true;
      else if (size.width >= size.height * 1.6) horizontalFirst = false;
    }
    if (horizontalFirst === undefined) horizontalFirst = previous !== "top" && previous !== "bottom";
    const chosen = horizontalFirst ? horizontal() ?? vertical() : vertical() ?? horizontal();
    if (!chosen) return;
    const places = this.positionPlaces();
    places[tabId] = {
      targetId: chosen[1],
      side: chosen[0],
      width: Number.isFinite(size?.width) ? Math.round(size.width) : null,
      height: Number.isFinite(size?.height) ? Math.round(size.height) : null,
      full,
      at: Date.now(),
    };
    setShared(JING_POS_KEY, places);
  }

  // pane.split only adds a right/bottom child, and a new split starts at half
  // the space. A pane that was closed on the left/top comes back beside the
  // target and swaps places with it; then layout.resize (which takes a pane id
  // too) restores the dimension the reader had dragged it to. The pane can take
  // a moment to appear in panes(), and the split's own layout pass can land
  // after it does, so place it now and resize again once things settle.
  restoreJingPlace(cx, tabId, targetId, side, size) {
    const stacked = side === "top" || side === "bottom";
    const raw = stacked ? size?.height : size?.width;
    const px = Number.isFinite(raw)
      ? Math.round(clamp(raw + (stacked ? PANE_CHROME_H : PANE_CHROME_W), 160, 2000))
      : null;
    let placed = false;
    let attempts = 0;
    const resize = (jing) => {
      if (px !== null) run("layout.resize", { id: jing.pane, px });
    };
    const place = () => {
      const jing = panes().find(p => p.tab === tabId && p.mod === "jing-show");
      if (!jing) {
        if (++attempts <= 20) cx.timer.after(100, place);
        return;
      }
      if (!placed) {
        placed = true;
        if (side === "left" || side === "top") {
          run("pane.swap", { pane: jing.pane, target: targetId });
        }
        // A fixed jing.show width must not size the tab: left without a
        // share, the sibling would give up its space and the whole tab would
        // shrink to the jing pane on every open.
        run("layout.resize", { id: targetId, weight: 1 });
        // A split started from a key or a click is focused by the split, but
        // the event's own focus handling lands back on the old pane when it
        // ends. Focus here, after the event, or j/k go to the terminal until
        // the pane is clicked.
        cx.timer.after(60, () => {
          run("pane.focus", { pane: jing.pane });
          // The pane was focused, but its mod still has to take its own focus
          // handle: otherwise keys reach the pane and its view ignores them.
          run("jing-show.focus");
        });
      }
      resize(jing);
    };
    place();
    if (px !== null) {
      cx.timer.after(150, () => {
        const jing = panes().find(p => p.tab === tabId && p.mod === "jing-show");
        if (jing) resize(jing);
      });
      cx.timer.after(700, () => {
        const jing = panes().find(p => p.tab === tabId && p.mod === "jing-show");
        if (jing) resize(jing);
      });
    }
  }

  render() {
    const t = theme();
    const jingOn = this.opening || this.hasJing();
    this.shown = jingOn;
    return h_flex().size_full().items_center().justify_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("pane-jing-show").size(26).flex_none().items_center().justify_center().rounded(6)
        .bg(jingOn ? t.selected : t.chrome).text_color(jingOn ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click((_e, cx) => {
          this.toggleJing(cx);
          cx.notify();
          // The split/close lands a frame or two later; keep the highlight in
          // step without waiting for the poll.
          cx.timer.after(250, (cx) => this.refresh(cx));
          cx.timer.after(900, (cx) => this.refresh(cx));
        })
        .child(image("mods/jing-toggle/logo-gray.png").size(16)));
  }
}
