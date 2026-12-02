import type { PluginClientContext } from '@getpaseo/plugin/client'
import { FeedPanel } from './client/feed-panel'

const panelId = 'feed'

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: panelId,
    title: 'jing.show',
    icon: 'Newspaper',
    locations: ['workspace', 'explorer'],
    Component: FeedPanel,
  })

  client.addCommandCenterItem({
    id: 'open-feed',
    title: '打开 jing.show',
    icon: 'Newspaper',
    keywords: ['jing.show', 'news', '静show', '资讯'],
    context: 'workspace',
    onSelect: ({ openPanel }) => openPanel(panelId),
  })

  return () => {}
}
