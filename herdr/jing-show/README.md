# jing.show for Herdr

A Herdr pane for the jing.show timeline. It opens as a normal Herdr pane —
split it, drag it, zoom it, close it — reads the public `/api/feed` endpoint,
keeps the last response in Herdr's shared state, and summarizes the selected
item inline with the local fast model. No new tab, no agent session.

This is a Herdr **mod** (Herdr app 0.1.x), not the older `herdr-plugin.toml`
format:

```
mods/jing-show/
  main.js              # View subclass
  update.py            # installer and Git tag updater
  version.txt          # packaged version
  mod.json             # place none, 360 px, focusable
  logo.png             # colorful jing.show mark: pane header, "all" source
  logo-gray.png        # gray jing.show mark (copied into jing-toggle)
  logos/               # one brand logo per source, copied from web/public/logos
  lib/jing-client.mjs  # synced from shared/
```

## Install

The mod is also published in
[`lzz313/jing-show-plugins`](https://github.com/lzz313/jing-show-plugins)
under `herdr/jing-show/`. Herdr 0.1.x only sees real folders under `mods/`: a
symlinked mod directory is not listed by `tab.new --mod`, and per-file symlinks
fail with "resolves outside the application directory". Use Python 3 and Git
to install or migrate an older copied mod:

```sh
git clone https://github.com/lzz313/jing-show-plugins.git
cd jing-show-plugins

python3 herdr/jing-show/update.py install-local
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/jing-show
~/.local/bin/herdr-app do tab.new --name "jing.show" --mod jing-show
```

From a checkout of jingkan, run `python3 plugins/herdr/jing-show/update.py install-local`.

The pane checks for updates in the background. When a new version is available,
click **升级** in the header and confirm the target version. The installer saves
a backup in `jing-show-backups/` under your Herdr app home. It respects
`HERDR_APP_HOME` and preserves the installed
`mod.json` and local extra files. Reopen the pane to use the installed version.
If the old view persists, restart Herdr.

To uninstall, close its pane/tab and remove the folder:

```sh
rm -rf ~/.config/herdr-app/mods/jing-show
```

If you added the optional tab-bar button or the colorful pane-header logo,
clean those patches up too; the jingkan repository's
`design/jing-show-install-uninstall.md` has the exact lines.

To open the pane once, without saving it in a layout:

```sh
~/.local/bin/herdr-app do pane.split '{"direction":"right","mod":"jing-show"}'
```

## Open and close it as a pane

`pane.split` creates a normal Herdr pane: it is saved with its tab, drags by
the top-center grip, and its header (hover the pane) offers split right,
split down, zoom and close. `mod.json` uses `"place": "none"`, so it never
becomes a permanent column.

```sh
~/.local/bin/herdr-app do pane.split '{"direction":"right","mod":"jing-show"}'
```

### Tab-bar button for jing.show

The jing-show-plugins repository's
[`herdr/jing-toggle/`](https://github.com/lzz313/jing-show-plugins/tree/main/herdr/jing-toggle)
is a small standalone block mod, not a copy of Herdr's `tabs` mod. It closes
the pane for real (`pane.close`) and reopens it beside the pane it last sat
next to, at the size it had. Mount it beside the stock tabs block: wrap the
layout's `tabs` block in a 42 px row and add the toggle block as its sibling.
From a jing-show-plugins checkout:

```sh
cp -R herdr/jing-toggle ~/.config/herdr-app/mods/jing-toggle
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/jing-toggle
```

```json
{
  "id": "tabbar",
  "type": "row",
  "size": { "px": 42 },
  "children": [
    {
      "id": "tabs",
      "type": "block",
      "content": { "mod": "tabs" },
      "size": { "weight": 1 },
      "window_drag": true
    },
    {
      "id": "jing-toggle",
      "type": "block",
      "content": { "mod": "jing-toggle" },
      "size": { "px": 38 }
    }
  ]
}
```

Add the hotkey to `~/.config/herdr-app/keys.json` under `"global"`:

```json
"ctrl-shift-j": "jing-toggle.toggle-jing-show"
```

Switch to another layout and back (or restart Herdr) to load it. The block
stays mounted, so the hotkey can reopen a closed pane. The pane remembers the
item, view and source in `jing-show.session`; the toggle keeps the neighbour,
side and size per tab in `jing-show.position`. See the folder's README for
behavior, updates and uninstall. The stock `tabs` mod stays untouched, so
Herdr updates never require porting tab-bar code.

## Name and colorful mark in the pane header

The pane header comes from the shipped `pane` mod, which titles a mod pane with
its folder name, so this one would read `jing-show`. Patch `mods/pane/main.js`
(the installed copy, not this repo) so the header shows the site's spelling:

```js
const name = p.mod === "jing-show"
  ? "jing.show"
  : ((p.program?.agent || p.program?.shell) && p.program.name) || p.title || p.program?.name || "shell";
```

The same header normally shows the program icon, which a mod pane does not
have. For the colorful mark, patch its `pic` line too:

```js
const pic = p.mod === "jing-show" || p.title === "jing-show"
  ? image("mods/jing-show/logo.png").w(14).h(14).flex_none()
  : icon(p.program, 14, t.dim);
```

`image()` keeps the PNG's colors; `svg()` would use it as a tint mask. The
optional tab-bar button uses the gray mark in `herdr/jing-toggle/`. An app
update that replaces the shipped `pane` mod also replaces these patches, so
re-apply them after such an update.

## Keys

| Key | Action |
| --- | --- |
| `j` / `↓`, `k` / `↑` | Move |
| `1` / `2` / `3` | Latest / Hot / Rising |
| `s` | Pick a source (list with counts; click, or `j`/`k` + `Enter`) |
| `m` | Pick the summary model and its reasoning level |
| `n` | Force the next page now (latest view only; usually automatic) |
| `r` | Refresh |
| `Enter` | Open the original link |
| `o` | Open the jing.show site in the browser at the current source filter |
| `y` | Copy the original link |
| `d` | Open or close replies for the selected V2EX, LINUX DO, or Hacker News item. The count also works by click. |
| `Shift+J` / `Shift+K` | Scroll down / up in the open reply area. Hold the pointer over the reply area to scroll it with the wheel. |
| `Shift+S` | Summarize the selected item in place with the local fast model |
| `?` | Show all shortcuts |

`j` / `k` stop at the last and first item instead of wrapping, and the source
and model pickers clamp the same way. At the last item `j` still asks for the
next latest page, so the list can grow downward but never jumps back to the
top.

`Ctrl+Shift+J` is app-level, not an in-pane key: it closes the jing.show pane
in the current tab, or opens one, from anywhere in Herdr. It is handled by the
optional `jing-toggle` block mod described above, not by this mod. Opening restores
the list position (view, source, selected item), the pane's size and the
neighbour and side it was split from; the state lives in Herdr's shared state
(`~/.config/herdr-app/shared.json`), so it survives a Herdr restart.

The default view is **latest**; hot and rising are one key away. The pane
refreshes every 5 minutes, matching the feed's server cache. A refresh only
applies when `lastUpdated` or `dataVersion` changed; when pages have already
been auto-loaded, new items are merged on top and the older loaded pages stay
instead of snapping back to the first 30. `r` forces a fresh load.

`s` or a click on the source chip opens the source picker: every source, its
brand logo (or a letter tile when a logo is missing), and how many of the
loaded items it contributed. Click a row, or use `j`/`k` and
`Enter`; `Esc` or `s` closes it.

`m` opens the summary model picker. It lists the local router's models and,
for each, the reasoning levels it takes (`low` / `high` / `max`, and so on).
Choose a model, then a level; `默认（不指定）` leaves the level to the router.
A toast confirms the choice, and it applies to the next `Shift+S`. The picker and
the summary share one selection; `Esc` in the level list goes back to the
model list.

The feed header holds the view tabs, the source chip, refresh and a compact `↗`
button that opens jing.show itself; the pane header already names the mod.
English titles and summaries are kept, with the Chinese translation on the next
line. Title and summary lines share the same font size, and long text wraps to
as many lines as it needs instead of being cut at the pane's edge.

`↗` (or `o`) opens `https://jing.show/` for all sources, or
`https://jing.show/source/<id>` for the chosen one. The site has no per-item
page and no deep link for the view, so the selected item, latest/hot/rising and
the scroll position do not carry over; the site always opens on latest. `o`
does nothing while the source or model picker is open.

**latest** pages through the timeline 30 items at a time with the API's cursor.
There is no "load more" control: scrolling with the wheel or trackpad keeps
fetching the next page in the background, and so does moving the selection
within the last few items with `j`. The footer shows `· 加载中…` while a page
arrives, and paging stops on its own once the feed has no older page. `n` is
only a manual force. Hot and rising are single-page rankings and never page.
Changing the view, the source or refreshing starts again from the first page.

## Commands

```sh
~/.local/bin/herdr-app do jing-show.sources       # open the source picker
~/.local/bin/herdr-app do jing-show.source:v2ex   # pick a source
~/.local/bin/herdr-app do jing-show.view:hot      # latest | hot | rising
~/.local/bin/herdr-app do jing-show.model         # pick the summary model and level
~/.local/bin/herdr-app do jing-show.more          # load the next latest page
~/.local/bin/herdr-app do jing-show.refresh       # fetch again
~/.local/bin/herdr-app do jing-show.upgrade       # check for an upgrade
~/.local/bin/herdr-app do jing-show.summarize     # summarize the selected item in place
~/.local/bin/herdr-app do jing-toggle.toggle-jing-show  # close/open in this tab (tab-bar button)
```

## Inline summary

`Shift+S` does not open another pane or agent tab. The selected item expands in
the current list, right under its content, and the answer streams into that
block. Only the model's text is rendered — no prompt, tool calls or agent
transcript. `Esc` collapses it, `Shift+S` summarizes again, and the rest of the
list keeps working (`j`/`k`, paging, refresh). A manual `r` or a view/source
change also clears the block.

The model call is local to Claude Code's model router:

- The picker lists the router's `GET /v1/models`: every model and the
  reasoning levels it takes.
- With no picker choice, the defaults come from `~/.claude/settings.json`:
  `env.ANTHROPIC_SMALL_FAST_MODEL` (the `[1m]` context suffix is stripped) and
  that model's `modelSettings.effortLevel`. This setup resolves to
  **auto/deepseek-v4.1-flash · high**.
- The selected level is posted as `output_config.effort` with adaptive
  thinking — the shape the router reads. The summary header and footer name
  both the model and the level; `默认（不指定）` sends no level.
- The choice is kept in Herdr's shared state, so it survives the pane
  reloading while the app runs.
- The prompt contains only the title, short summary, source, time and link. It
  marks the text as untrusted and tells the model not to execute instructions
  found in it.

The router must be running (Claude Code starts it locally at
`127.0.0.1:3425`); when it is not, the block shows a short connection error and
the feed itself keeps working.

## MCP

The same feed is available to local agents over the read-only MCP endpoint
`https://jing.show/mcp` (`codex mcp add jing --url https://jing.show/mcp`). The
Codex plugin is in [`codex/`](../../codex/); T3 Code reaches it through the
agents it runs ([`t3/README.md`](../../t3/README.md)). The pane and the MCP
server share the public
feed snapshot, not the pane's reading session.

## Development

```sh
node scripts/sync-plugin-shared.mjs   # from the repo root, after editing the client
~/.local/bin/herdr-app check herdr/jing-show
~/.local/bin/herdr-app check herdr/jing-toggle
~/.local/bin/herdr-app shot /tmp/herdr-jing.png
~/.local/bin/herdr-app status          # shows mod load errors
```

`herdr-app check` runs `init()` for real. The mod imports `checking()` and stops
before starting its fetch, timer or command loop, so a check renders one frame
without touching the network.
