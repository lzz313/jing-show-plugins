import type { PluginServerContext } from '@getpaseo/plugin/server'
import { getFeed } from './shared/feed'
import { fetchFeed } from './shared/jing-client.mjs'

export default function contribute(server: PluginServerContext) {
  server.handle(getFeed, async (input) => {
    const page = await fetchFeed(input)
    return {
      items: page.items
        .filter(({ id }) => id.length > 0)
        .map(({ id, title, summary, sourceName, timeLabel, url }) => ({
          id, title, summary, sourceName, timeLabel, url,
        })),
      nextCursor: page.nextCursor,
    }
  })

  return () => {}
}
