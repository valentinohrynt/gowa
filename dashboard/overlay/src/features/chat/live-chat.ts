import type { MessageInfo } from '@/api/chat'

export const CHAT_LIST_POLL_MS = 3_000
export const THREAD_POLL_MS = 2_000

export function compactChatTime(timestamp: string, now = new Date()): string {
  const date = new Date(timestamp)
  if (!Number.isFinite(date.getTime())) return ''
  if (date.toDateString() === now.toDateString()) return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  return date.toLocaleDateString([], { month: 'short', day: 'numeric', ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })
}

export function previewText(message: Pick<MessageInfo, 'content' | 'media_type' | 'is_from_me'>): string {
  const content = message.content?.trim().replace(/\s+/g, ' ')
  return (message.is_from_me ? 'You: ' : '') + (content || message.media_type || 'Message')
}

export function isNearBottom(viewport: Pick<HTMLElement, 'scrollHeight' | 'scrollTop' | 'clientHeight'>): boolean {
  return viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight <= 96
}
