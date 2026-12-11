// Derived from Herdr's bundled `tabs` mod (Apache-2.0; see LICENSE), with the
// jing.show toggle added: the tab-bar button and Ctrl+Shift+J close the
// jing.show pane for real, remembering the neighbour, side and size, and
// reopen it there. See README.md in this folder.
import { View, div, svg, image } from "gpui-kit";
import { h_flex, ScrollHandle } from "gpui-base";
import { spaces, panes, run, openOverlay, theme, window, shared, setShared, layout, settings, focused, checking, nextCommand, notify } from "herdr";

// Closing removes the pane; reopening splits a new copy beside the pane it last
// sat next to, at the size the reader had dragged it to. The neighbour and side
// are kept per tab: pane ids change when the app restarts, while tab ids
// survive. The item being read and the size live in keys the pane itself writes.
const JING_SIZE_KEY = "jing-show.size";
const JING_POS_KEY = "jing-show.position";
// layout.resize sizes the pane slot; the mod reports its content box, which
// leaves out the pane border (1 px each side) and, when stacked, the header.
const PANE_CHROME_W = 2;
const PANE_CHROME_H = 32;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));

// Same as the agents mod: drops a status glyph, keeps a leading bracket or quote.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();

// A tab Herdr named (unnamed, or after its program) follows its agent's live
// title, as the agents list does; a name the person gave stays.
function label(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  // clean() would strip a path's leading ~ or /: test the title with only its status glyph gone.
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

export default class Tabs extends View {
  init(_props, cx) {
    this.pressed = null;
    this.scroll = ScrollHandle.new();
    try { this.panels = JSON.parse(localStorage.getItem("panels") ?? "{}"); } catch { this.panels = {}; }
    if (!this.panels || typeof this.panels !== "object" || Array.isArray(this.panels)) this.panels = {};
    this.swipe = { acc: 0, steps: 0, at: 0, last: 0 };
    this.lastToggle = 0;
    this.closing = null;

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
  }

  currentTabId() {
    return focused()?.tab ?? spaces().find(s => s.active)?.tabs.find(tab => tab.active)?.id;
  }

  // Tab-bar button and Ctrl+Shift+J share this: close the jing.show pane in
  // this tab (the focused one first), else split one in beside the pane it
  // last sat next to — or the focused pane the first time. Panes in other
  // tabs are never touched.
  toggleJing(cx) {
    const now = Date.now();
    if (now - this.lastToggle < 250) return;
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
    this.openJing(cx, tabId, inTab);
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
  openJing(cx, tabId, inTab) {
    const focusedId = focused()?.pane;
    const saved = this.positionPlaces()[tabId];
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
  // keyboard focus one way names the pane actually there; focus comes back,
  // then the pane closes. A clearly tall or wide pane only probes one axis; a
  // nearly square one probes both.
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
      const firstAxis = i >= 2 && (around[directions[0]] || around[directions[1]]);
      if (firstAxis || i >= directions.length) {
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
          around[direction] = focused()?.pane ?? null;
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

  // One tab per wheel notch. A touchpad or smooth-scrolling mouse sends many
  // small events per gesture: a short swipe or one smoothed notch (about
  // 25 px) switches one tab, a longer swipe keeps going a tab per 60 px, at
  // most one every 100 ms so each shows.
  wheel(e) {
    if (e.delta_lines) {
      if (e.delta_lines.y) run(e.delta_lines.y > 0 ? "tab.prev" : "tab.next");
      return;
    }
    const s = this.swipe, now = Date.now();
    // Phases often arrive only as moves (a macOS touchpad included): a pause
    // or a turn starts a new gesture.
    if (e.touch_phase === "started" || now - s.at > 250 || e.delta.y * s.acc < 0) Object.assign(s, { acc: 0, steps: 0 });
    s.at = now;
    s.acc += e.delta.y;
    const need = s.steps ? 60 : 20;
    if (Math.abs(s.acc) < need || now - s.last < 100) return;
    s.acc -= Math.sign(s.acc) * need;
    s.steps++;
    s.last = now;
    run(e.delta.y > 0 ? "tab.prev" : "tab.next");
  }

  // The side panel is remembered per space: switching shows that space's choice
  // (closed if it never had one), and opening or closing it records it.
  syncPanel(space, panel, body, enabled) {
    if (!space || !panel) return;
    const now = panel.hidden ? null : body?.active ?? null;
    if (space.id !== this.space) {
      const first = this.space === undefined;
      this.space = space.id; this.pending = null;
      if (!(first && !(space.id in this.panels))) {
        const stored = this.panels[space.id] ?? null, want = enabled.includes(stored) ? stored : null;
        if (want !== now) {
          this.pending = { want, until: Date.now() + 1000 };
          if (want) { run("layout.select", { stack: "panel-body", child: want }); run("layout.show", { id: "panel" }); }
          else run("layout.hide", { id: "panel" });
          return;
        }
      }
    }
    // Until the restore lands (or something else won), the old state isn't a choice.
    if (this.pending) {
      if (this.pending.want !== now && Date.now() < this.pending.until) return;
      this.pending = null;
    }
    if (this.panels[space.id] === now) return;
    this.panels[space.id] = now;
    localStorage.setItem("panels", JSON.stringify(this.panels));
  }

  render() {
    const t = theme();
    const space = spaces().find(p => p.active);
    const shown = space?.tabs ?? [];
    const active = shown.findIndex(tab => tab.active);
    const selected = shown[active]?.id;
    if (selected !== this.selected || active !== this.selectedIndex) {
      this.selected = selected;
      this.selectedIndex = active;
      if (active >= 0) this.scroll.scroll_to_item(active);
    }
    const stop = (_e, cx) => cx.stop_propagation();
    const button = (id, label, action) => div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6).text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground))
      .on_mouse_down("left", stop).on_click(action).child(label);
    const item = (c, i) => {
      const lead = panes().find(p => p.tab === c.id && p.program?.agent) ?? panes().find(p => p.tab === c.id);
      const program = lead?.program;
      const name = label(c, lead);
      return h_flex().id(`tab-${c.id}`).h(29).px(10).gap(7).rounded(7).items_center().flex_none().text_size(12.8)
        // A rename or status dot on this or an earlier tab can push the active one out.
        .when(i <= active, el => el.on_size_change((_size, cx) => { this.scroll.scroll_to_item(active); cx.notify(); }))
        .border(1).border_color(c.active ? t.border : t.chrome).bg(c.active ? t.raised : t.chrome).text_color(c.active ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover))
        .on_mouse_down("left", (e, cx) => { cx.stop_propagation(); this.pressed = i; if (e.click_count === 2) run("tab.rename", { id: c.id }); })
        .on_mouse_up("left", () => {
          const from = this.pressed; this.pressed = null;
          if (from !== null && from !== i) run("tab.move", { id: shown[from].id, index: space.tabs.findIndex(x => x.id === c.id) + 1 });
          else run("tab.select", { id: c.id });
        })
        .on_mouse_down("right", (_e, cx) => { cx.stop_propagation(); openOverlay({ mod: "menu", kind: "popup", width: 200, props: { tab: "tab", target: { id: c.id, space: space.id } } }); })
        .when(Boolean(program?.icon), el => el.child(program.tint ? svg(program.icon).size(14).text_color(t.muted) : image(program.icon).size(14)))
        .child(div().max_w(170).truncate().child(c.zoomed ? `${name} Z` : name))
        .when(c.status === "working", el => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900)))
        .when(c.status === "blocked" || c.status === "done", el => el.child(div().size(6).rounded(3).bg(t[c.status])))
        .when(c.active, el => el.child(div().id(`close-${c.id}`).text_color(t.dim).on_mouse_down("left", stop).on_click((_e, cx) => { cx.stop_propagation(); run("tab.close", { id: c.id }); }).child(svg("mods/pane/close.svg").size(12))));
    };
    const root = layout(), sidebar = find(root, "sidebar"), w = window();
    // Old saved rails and a dragged-narrow sidebar can be smaller than the window buttons.
    const lightsPadding = w?.platform === "macos" && w.titlebar === "none" && !w.fullscreen && root?.traffic_lights
      ? Math.max(10, (root.traffic_lights[0] + 64) / settings().zoom - (sidebar?.hidden ? 0 : sidebar?.size?.px ?? 0))
      : 10;
    const panel = find(root, "panel"), body = find(root, "panel-body");
    const enabled = shared("workspace.panels") ?? ["files", "changes"];
    this.syncPanel(space, panel, body, enabled);
    const panelButton = (id, label, icon) => {
      const on = panel && !panel.hidden && body?.active === id;
      return h_flex().id(`panel-${id}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
        .on_click(() => {
          if (on) run("layout.hide", { id: "panel" });
          else { run("layout.select", { stack: "panel-body", child: id }); run("layout.show", { id: "panel" }); }
        }).child(svg(icon).size(14)).child(label);
    };
    // jing.show is a real pane: split it into the current tab, or hide/show
    // the one already there (hidden panes keep their slot). The pane header
    // (pane mod) handles close/split/zoom.
    const tabId = this.currentTabId();
    const jingPane = panes().find(pane => pane.mod === "jing-show" && pane.tab === tabId);
    const jingOn = Boolean(jingPane);
    const jingButton = h_flex().id("pane-jing-show").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
      .text_size(12).bg(jingOn ? t.selected : t.chrome).text_color(jingOn ? t.foreground : t.muted)
      .hover(s => s.bg(t.hover)).on_mouse_down("left", stop)
      .on_click((_e, cx) => this.toggleJing(cx))
      .child(image("mods/jing-show/logo-gray.png").size(14)).child("jing.show");
    return h_flex().size_full().min_w(0).px(10).pl(lightsPadding).gap(3).items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .on_mouse_up("left", () => { this.pressed = null; })
      .on_scroll_wheel(e => this.wheel(e))
      .child(h_flex().id("tab-scroll").flex_1().min_w(0).h_full().items_center().gap(3).overflow_x_scrollbar().track_scroll(this.scroll)
        .on_size_change((_size, cx) => { if (active >= 0) { this.scroll.scroll_to_item(active); cx.notify(); } })
        .children(shown.map(item)))
      .child(button("tab-new", "+", () => openOverlay({ mod: "new-menu", kind: "popup", width: 250, height: 512 })))
      .when(enabled.includes("files"), el => el.child(panelButton("files", "Files", "mods/files/file.svg")))
      .when(enabled.includes("changes"), el => el.child(panelButton("changes", "Changes", "mods/changes/changes.svg")))
      .child(jingButton)
      .when(w?.buttons, el => el.child(button("minimize", w.platform === "windows" ? svg("mods/tabs-jing/win-min.svg").size(16) : "−", () => run("window.minimize")))
        .child(button("maximize", w.platform === "windows" ? svg(`mods/tabs-jing/${w.maximized ? "win-restore" : "win-max"}.svg`).size(16) : "□", () => run("window.maximize")))
        .child(button("close-window", w.platform === "windows" ? svg("mods/tabs-jing/win-close.svg").size(16) : svg("mods/pane/close.svg").size(13), () => run("window.close"))));
  }
}
