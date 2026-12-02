# jing.show for Paseo

Open the jing.show tech news timeline next to your agent. Browse the latest,
hot, and rising stories, filter by source, and open the original articles.
The Paseo daemon reads the public jing.show API with no account or model
provider required.

## Install

Use Paseo 0.17.4 or newer on the daemon and connected app. Turn on
**Enable plugins** under **Settings → Plugins** on the daemon you use.

```sh
paseo plugin add git:lzz313/jing-show-plugins:paseo
```

For a local checkout, run `paseo plugin install "$PWD"` from this directory on
the daemon host. Verify the installation with `paseo plugin ls jing-show`.

Open a workspace and choose **打开 jing.show** in the command center. The
panel is also available from the Explorer's panel picker. On phones, the same
panel opens in the workspace's single pane. View and source are saved per tab.
Use a card's reply or comment count to read V2EX, LINUX DO, and Hacker News
replies in the current workspace.

```sh
paseo plugin update jing-show
paseo plugin remove jing-show
```

For a local install, apply source changes with `paseo plugin reload jing-show`.
Run `npm install` and `npm run typecheck` here for development. The runtime
loads React Native and the other client libraries from Paseo.
