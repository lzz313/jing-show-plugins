import { useRpc, type PluginWorkspacePanelProps } from '@getpaseo/plugin/client'
import { ExternalLink, Modal } from '@getpaseo/plugin/client/ui'
import { useEffect, useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { getReplies, type FeedCard } from '../shared/feed'
import { formatReplyMeta, replyLoadError, type ReplyData } from '../shared/jing-client.mjs'

export function ReplySheet({ item, theme, onClose }: {
  item: FeedCard
  theme: PluginWorkspacePanelProps['theme']
  onClose: () => void
}) {
  const request = useRpc(getReplies)
  const [data, setData] = useState<ReplyData | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [visible, setVisible] = useState(20)
  const { colors } = theme

  useEffect(() => {
    let active = true
    void request({ id: item.id }).then(
      (result) => { if (active) setData(result) },
      (failure) => { if (active) setError(replyLoadError(failure)) },
    )
    return () => { active = false }
  }, [item.id, request, attempt])

  const meta = { color: colors.foregroundMuted, fontSize: 12 }
  const link = { color: colors.accent, textDecorationLine: 'underline' as const }
  return (
    <Modal open title="原帖回复" onOpenChange={(open) => { if (!open) onClose() }}>
      <Modal.Content>
        <Text style={{ color: colors.foreground, fontSize: 16, fontWeight: '600' }}>{item.title}</Text>
        {item.url ? <ExternalLink href={item.url}><Text style={link}>打开原帖</Text></ExternalLink> : null}
        {error ? (
          <View style={{ gap: 8 }}>
            <Text accessibilityRole="alert" style={{ color: colors.statusDanger }}>{error}</Text>
            <Pressable accessibilityRole="button" onPress={() => {
              setError('')
              setAttempt((value) => value + 1)
            }}><Text style={link}>重试</Text></Pressable>
          </View>
        ) : !data ? <ActivityIndicator color={colors.accent} accessibilityLabel="正在读取回复" /> : (
          <>
            {data.replies.length === 0 ? <Text style={meta}>暂无回复</Text> : null}
            {data.replies.slice(0, visible).map((reply, index) => (
              <View key={index} style={{ marginStart: reply.depth * 10, gap: 4 }}>
                <Text style={meta}>{formatReplyMeta(reply)}</Text>
                <Text selectable style={{ color: colors.foreground }}>{reply.text}</Text>
              </View>
            ))}
            {visible < data.replies.length ? (
              <Pressable accessibilityRole="button" onPress={() => setVisible((count) => count + 20)}>
                <Text style={link}>查看更多</Text>
              </Pressable>
            ) : null}
            {data.truncated ? <Text style={meta}>仅显示部分回复，完整内容可在原帖查看。</Text> : null}
          </>
        )}
      </Modal.Content>
    </Modal>
  )
}
