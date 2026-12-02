import { defineRpc } from '@getpaseo/plugin'
import { z } from 'zod'
import { SOURCE_ORDER, VIEWS } from './jing-client.mjs'

export const filtersSchema = z.object({
  view: z.enum(VIEWS.map(({ id }) => id)),
  source: z.enum(['all', ...SOURCE_ORDER]),
})

export type FeedFilters = z.infer<typeof filtersSchema>
export const defaultFilters: FeedFilters = { view: 'latest', source: 'all' }

const cardSchema = z.object({
  id: z.string().min(1),
  title: z.string(),
  summary: z.string(),
  sourceName: z.string(),
  timeLabel: z.string(),
  url: z.string(),
  replyLabel: z.string().optional(),
})

export type FeedCard = z.infer<typeof cardSchema>

export const getFeed = defineRpc({
  name: 'feed.get',
  input: filtersSchema.extend({ cursor: z.string().min(1).optional() }),
  output: z.object({
    items: z.array(cardSchema),
    nextCursor: z.string().nullable(),
  }),
})

export const getReplies = defineRpc({
  name: 'replies.get',
  input: z.object({ id: z.string().min(1) }),
  output: z.object({
    replies: z.array(z.object({
      author: z.string(),
      text: z.string(),
      createdAt: z.number(),
      depth: z.number(),
      floor: z.number(),
      replyTo: z.number(),
    })),
    truncated: z.boolean(),
  }),
})
