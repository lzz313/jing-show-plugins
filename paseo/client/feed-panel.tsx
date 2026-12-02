import { useRpc, useTabState, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { ExternalLink, Modal, useToast } from '@getpaseo/plugin/client/ui'
import { useInfiniteQuery } from '@tanstack/react-query'
import { useMemo, useState } from 'react'
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { defaultFilters, filtersSchema, getFeed, type FeedCard } from '../shared/feed'
import { sourceOptions, VIEWS } from '../shared/jing-client.mjs'
import { ReplySheet } from './reply-sheet'

const sources = sourceOptions()

export function FeedPanel({ theme, layout, host, tab }: PluginWorkspacePanelProps) {
  const [filters, setFilters] = useTabState(tab, filtersSchema, defaultFilters)
  const [sourcePickerOpen, setSourcePickerOpen] = useState(false)
  const [replyItem, setReplyItem] = useState<FeedCard | null>(null)
  const fetchPage = useRpc(getFeed)
  const toast = useToast()
  const colors = theme.colors
  const styles = useMemo(() => createStyles(colors, layout.compact), [colors, layout.compact])
  const query = useInfiniteQuery({
    queryKey: ['jing-show', host.id, filters.view, filters.source],
    queryFn: ({ pageParam }) => fetchPage({ ...filters, cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: ({ nextCursor }, _pages, _cursor, previousCursors) =>
      nextCursor && !previousCursors.includes(nextCursor) ? nextCursor : undefined,
    retry: false,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
  })
  const items = useMemo(() => {
    const byId = new Map<string, FeedCard>()
    for (const page of query.data?.pages ?? []) {
      for (const item of page.items) {
        if (!byId.has(item.id)) byId.set(item.id, item)
      }
    }
    return [...byId.values()]
  }, [query.data])

  const refresh = () => void query.refetch()
  const loadMore = () => void query.fetchNextPage({ cancelRefetch: false })
  const sourceLabel = sources.find(({ value }) => value === filters.source)?.label ?? '全部来源'

  return (
    <View style={styles.panel}>
      <View style={styles.toolbar}>
        <View accessibilityRole="tablist" style={styles.views}>
          {VIEWS.map(({ id, label }) => {
            const selected = id === filters.view
            return (
              <Pressable
                key={id}
                accessibilityRole="tab"
                aria-selected={selected}
                onPress={() => setFilters({ ...filters, view: id })}
                style={[styles.view, selected && styles.selected]}
              >
                <Text style={[styles.controlText, selected && styles.selectedText]}>
                  {id === 'hot' ? '热门' : label}
                </Text>
              </Pressable>
            )
          })}
        </View>
        <View style={styles.filters}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`来源，${sourceLabel}`}
            aria-expanded={sourcePickerOpen}
            onPress={() => setSourcePickerOpen(true)}
            style={[styles.control, styles.source]}
          >
            <Text numberOfLines={1} style={styles.controlText}>来源 · {sourceLabel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={query.isFetching}
            onPress={refresh}
            style={[styles.control, query.isFetching && styles.disabled]}
          >
            <Text style={styles.controlText}>{query.isRefetching ? '刷新中…' : '刷新'}</Text>
          </Pressable>
        </View>
      </View>

      <FlatList
        key={`${filters.view}:${filters.source}`}
        data={items}
        keyExtractor={({ id }) => id}
        style={styles.list}
        contentContainerStyle={styles.listContent}
        renderItem={({ item }) => (
          <View style={styles.card}>
            <View style={styles.cardMeta}>
              <Text style={styles.metadata} numberOfLines={1}>
                {[item.sourceName, item.timeLabel].filter(Boolean).join(' · ')}
              </Text>
              {item.replyLabel ? (
                <Pressable accessibilityRole="button" accessibilityLabel={`${item.replyLabel}，查看回复`}
                  hitSlop={8} onPress={() => setReplyItem(item)}>
                  <Text style={[styles.metadata, styles.replyLink]}>{item.replyLabel}</Text>
                </Pressable>
              ) : null}
            </View>
            {item.url ? (
              <ExternalLink href={item.url} onError={() => toast.error('无法打开原文')}>
                <Text style={styles.link}>{item.title}</Text>
              </ExternalLink>
            ) : (
              <Text style={styles.title}>{item.title}</Text>
            )}
            {item.summary ? <Text style={styles.summary}>{item.summary}</Text> : null}
          </View>
        )}
        ListHeaderComponent={query.isRefetchError ? (
          <Text accessibilityRole="alert" style={styles.error}>刷新失败，仍显示已加载的资讯。</Text>
        ) : null}
        ListEmptyComponent={query.isPending ? (
          <ActivityIndicator color={colors.accent} accessibilityLabel="正在加载资讯" />
        ) : query.isError && !query.data ? (
          <View style={styles.feedback}>
            <Text accessibilityRole="alert" style={styles.error}>暂时无法加载资讯。</Text>
            <Pressable accessibilityRole="button" onPress={refresh} style={styles.control}>
              <Text style={styles.controlText}>重试</Text>
            </Pressable>
          </View>
        ) : (
          <Text style={styles.metadata}>{query.hasNextPage ? '本页暂无资讯' : '暂无资讯'}</Text>
        )}
        ListFooterComponent={query.hasNextPage ? (
          <View style={styles.feedback}>
            {query.isFetchNextPageError ? (
              <Text accessibilityRole="alert" style={styles.error}>加载更多失败。</Text>
            ) : null}
            <Pressable
              accessibilityRole="button"
              disabled={query.isFetching}
              onPress={loadMore}
              style={[styles.control, query.isFetching && styles.disabled]}
            >
              <Text style={styles.controlText}>
                {query.isFetchingNextPage ? '加载中…' : query.isFetchNextPageError ? '重试加载' : '加载更多'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      />

      {replyItem ? (
        <ReplySheet key={replyItem.id} item={replyItem} theme={theme} onClose={() => setReplyItem(null)} />
      ) : null}

      <Modal open={sourcePickerOpen} onOpenChange={setSourcePickerOpen} title="按来源筛选">
        <Modal.Content contentContainerStyle={styles.sourcePicker}>
          {sources.map(({ value, label }) => {
            const selected = filters.source === value
            return (
              <Pressable
                key={value}
                accessibilityRole="radio"
                aria-checked={selected}
                style={[styles.control, selected && styles.selected]}
                onPress={() => {
                  setFilters({ ...filters, source: value })
                  setSourcePickerOpen(false)
                }}
              >
                <Text style={[styles.controlText, selected && styles.selectedText]}>{label}</Text>
              </Pressable>
            )
          })}
        </Modal.Content>
      </Modal>
    </View>
  )
}

function createStyles(colors: PluginWorkspacePanelProps['theme']['colors'], compact: boolean) {
  const padding = compact ? 12 : 16
  const control = {
    backgroundColor: colors.surface2,
    borderRadius: 8,
    justifyContent: 'center' as const,
    minHeight: 44,
    paddingHorizontal: 12,
  }

  return StyleSheet.create({
    panel: { flex: 1, backgroundColor: colors.surface0 },
    toolbar: { padding, gap: 8, borderBottomWidth: 1, borderColor: colors.border },
    views: { flexDirection: 'row', gap: 6 },
    filters: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    control,
    controlText: { color: colors.foreground, fontSize: 14 },
    view: { ...control, flex: 1, alignItems: 'center' },
    selected: { backgroundColor: colors.accent },
    selectedText: { color: colors.accentForeground, fontWeight: '600' },
    source: { flex: 1, minWidth: 0 },
    sourcePicker: { padding, gap: 6 },
    disabled: { opacity: 0.65 },
    list: { flex: 1 },
    listContent: { padding, gap: 8 },
    card: { padding: 12, backgroundColor: colors.surface1, borderRadius: 10, gap: 5 },
    cardMeta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
    replyLink: { color: colors.accent, textDecorationLine: 'underline' },
    metadata: { color: colors.foregroundMuted, fontSize: 12, lineHeight: 18 },
    title: { color: colors.foreground, fontSize: 16, lineHeight: 23, fontWeight: '600' },
    link: { color: colors.foreground, fontSize: 16, lineHeight: 23, fontWeight: '600', textDecorationLine: 'underline' },
    summary: { color: colors.foregroundMuted, fontSize: 13, lineHeight: 19 },
    feedback: { gap: 8, alignItems: 'flex-start' },
    error: { color: colors.statusDanger, fontSize: 13, lineHeight: 19 },
  })
}
