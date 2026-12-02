import type { PluginServerContext } from '@getpaseo/plugin/server'
import { getFeed, getReplies } from './shared/feed'
import { fetchFeed, fetchReplies } from './shared/jing-client.mjs'

export default function contribute(server: PluginServerContext) {
  server.handle(getFeed, async (input) => {
    const page = await fetchFeed(input)
    return {
      items: page.items
        .filter(({ id }) => id.length > 0)
        .map(({ id, title, summary, sourceName, timeLabel, url, replyLabel }) => ({
          id, title, summary, sourceName, timeLabel, url, replyLabel,
        })),
      nextCursor: page.nextCursor,
    }
  })
  server.handle(getReplies, ({ id }) => fetchReplies(id))

  return () => {}
}
