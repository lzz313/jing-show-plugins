# jing.show toggle for Herdr

A copy of Herdr's bundled `tabs` mod (0.1.16) with one addition: a
**jing.show** button in the tab bar and the app-level `Ctrl+Shift+J` toggle.

The toggle really closes the jing.show pane (`pane.close`), remembering the
pane it sat next to, the side and its size. Pressing it again splits a new
copy in at that place and size. The item being read, the source and the view
are restored by the jing.show mod itself from `jing-show.session`.

## Install

Herdr only sees real folders under its `mods/` directory, and the layout must
mount this clone:

```sh
cp -R herdr/tabs-jing ~/.config/herdr-app/mods/tabs-jing
~/.local/bin/herdr-app check ~/.config/herdr-app/mods/tabs-jing
```

Point the `tabs` block at the clone in the layout you use
(`~/.config/herdr-app/layouts/main-markdown.json` here):

```json
"content": { "mod": "tabs-jing" }
```

Add the key binding to `~/.config/herdr-app/keys.json` under `"global"`:

```json
"ctrl-shift-j": "tabs-jing.toggle-jing-show"
```

Switch to another layout and back (or restart Herdr) to load the mod. The
button highlights while a jing.show pane is in the current tab.

The hotkey only reaches layouts that mount `tabs-jing`; in other layouts it
is swallowed. A command sent to `jing-show` itself cannot reopen a closed
pane, because Herdr delivers `<mod>.<command>` only to shown copies.

## Behavior

- Closing probes the keyboard focus around the pane to learn its neighbour
  and side, then closes it with `pane.close`. A pane with a clear long side
  probes one axis; a nearly square one probes both.
- The neighbour, side and content-box size are kept per tab in
  `jing-show.position` (`~/.config/herdr-app/shared.json`), because pane ids
  change when the app restarts while tab ids survive.
- Reopening splits beside the remembered pane; a left/top place uses
  `pane.swap`, then `layout.resize` restores the width or height. This is
  best-effort inside nested splits — Herdr clamps a size the split cannot
  hold — but the list position always restores.
- Closing through the pane header's × does not record a place; only the
  button and the hotkey do.

## Updates

This copy is based on the `tabs` mod shipped with Herdr 0.1.16. Herdr
replaces its shipped mods on update, so after a Herdr update compare this
file with `~/.config/herdr-app/mods/tabs/main.js` and port any tabs changes
manually. The other tabs features (panel buttons, swipe, rename, drag) are
unchanged.

## Uninstall

Point the layout's `tabs` block back at `tabs`, remove the key binding, and:

```sh
rm -rf ~/.config/herdr-app/mods/tabs-jing
```

The `jing-show.*` shared keys are harmless once the mod is gone.

## License

`main.js`, `mod.json` and the `win-*.svg` icons are derived from Herdr's
bundled `tabs` mod and are licensed under the Apache License, Version 2.0
(see `LICENSE`). Changes: the jing.show button, the toggle methods, and the
close/reopen state described above. See `NOTICE` for attribution.

The jing.show pane itself lives in [`../jing-show/`](../jing-show/).
