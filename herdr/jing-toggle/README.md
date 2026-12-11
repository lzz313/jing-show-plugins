# jing.show toggle for Herdr

A small Herdr block mod that adds a **jing.show** button to the tab bar and
handles the app-level `Ctrl+Shift+J` toggle. It is mounted **beside**
Herdr's own `tabs` block in the layout, so the shipped tabs mod is not copied,
patched or replaced.

The toggle really closes the jing.show pane (`pane.close`), remembering the
pane it sat next to, the side and its size. Pressing it again splits a new
copy in at that place and size. The item being read, the source and the view
are restored by the jing.show mod itself from `jing-show.session`.

## Install

Herdr only sees real folders under its `mods/` directory:

```sh
cp -R herdr/jing-toggle ~/.config/herdr-app/mods/jing-toggle
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/jing-toggle
```

## Layout

The block must be mounted to receive the command and to show the button.
Herdr's layout is a row/column/block tree; wrap the existing `tabs` block in a
row and add the toggle block as its sibling. In the personal layout you use
(`~/.config/herdr-app/layouts/main-markdown.json` here), the `work` column
changes from:

```json
{
  "id": "tabs",
  "type": "block",
  "content": { "mod": "tabs" },
  "size": { "px": 42 },
  "window_drag": true
}
```

to:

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

Restart Herdr or switch to another layout and back to load the new tree. The
button appears at the right end of the tab bar and highlights while a jing.show
pane is in the current tab. On Windows, where the `tabs` mod draws its own
window buttons, the toggle sits to their right; put it first in the row if you
prefer it on the other side. The hotkey only reaches layouts that mount
`jing-toggle`; in other layouts it is swallowed.

## Hotkey

Add the binding to `~/.config/herdr-app/keys.json` under `"global"`:

```json
"ctrl-shift-j": "jing-toggle.toggle-jing-show"
```

The block stays shown, so Herdr delivers `<mod>.<command>` even while the
jing.show pane is closed. A command sent to `jing-show` itself cannot reopen a
closed pane, because Herdr delivers commands only to shown copies.

## Behavior

- Closing probes the keyboard focus left, right, up and down to learn the
  neighbouring panes and whether the pane spanned the tab's full height or
  width, then closes it with `pane.close`.
- The neighbour, side, full-extent flag and content-box size are kept per tab
  in `jing-show.position` (`~/.config/herdr-app/shared.json`), because pane ids
  change when the app restarts while tab ids survive.
- A normal reopen splits beside the remembered pane; a left/top place uses
  `pane.swap`, then `layout.resize` restores the width or height.
- A pane that spanned the full height (or width) beside a container with
  several terminals cannot be reopened with a plain split: `pane.split` always
  nests inside the pane it starts from, so the new pane would only be half as
  tall as the one it replaced. The toggle rebuilds the container instead: it
  splits jing beside the first terminal and sizes it while still nested, parks
  the container's other terminals (they keep running and are reattached), swaps
  jing to the remembered side, and keeps the parked terminals back in their old
  order. The split exists before the others are parked, so the first terminal
  never fills the tab alone and the reopen does not flash. This takes about a
  second and briefly removes those terminal panes; their contents survive, but
  the container's internal divider comes back at half. Any tab that is not a
  simple stack/row of terminals (or that has a mod pane) falls back to a plain
  split.
- Closing through the pane header's × does not record a place; only the
  button and the hotkey do.
- Herdr does not re-render a block mod when panes change, so the button polls
  whether a jing.show pane is in the current tab once a second.

## Updates

This mod is independent of Herdr's `tabs` mod: a Herdr update never requires
porting tab-bar code. To update it, replace the installed folder (`cp -R` into
an existing directory would nest a second copy):

```sh
rm -rf ~/.config/herdr-app/mods/jing-toggle
cp -R herdr/jing-toggle ~/.config/herdr-app/mods/jing-toggle
```

`herdr/jing-show/update.py` updates only `herdr/jing-show`; the toggle is
copied separately for now.

## Uninstall

Put the stock `tabs` block back (`"content": { "mod": "tabs" }`), remove the
key binding, and:

```sh
rm -rf ~/.config/herdr-app/mods/jing-toggle
```

The `jing-show.*` shared keys are harmless once the mod is gone.

## License

MIT, like the rest of this repository; the logo is jing.show's. The jing.show
pane itself lives in [`../jing-show/`](../jing-show/).
