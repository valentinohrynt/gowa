import { useLayoutEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ChevronLeft, History, Loader2, Paperclip, Reply, Search, Send, X } from 'lucide-react'
import { getChatMessages, requestChatHistory, type ChatInfo, type MessageInfo } from '@/api/chat'
import { sendText, sendImage, sendVideo, sendAudio, sendFile } from '@/api/send'
import { assertActiveConnection } from '@/lib/connection-guard'
import { useDeviceStore } from '@/stores/device'
import { useWsStore } from '@/lib/ws'
import { THREAD_POLL_MS, compactChatTime, isNearBottom, previewText } from '@/features/chat/live-chat'
import { FormattedText } from '@/features/chat/formatted-text'
import { MessageMedia } from '@/features/chat/message-media'
import { ChatControls } from '@/features/chat/chat-controls'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { chatMessagesQueryKey } from '@/features/chat/device-scope'
import { connectionPlaceholder, trackedQueryFn } from '@/lib/private-query'
import { useConnection } from '@/stores/connection'
import { chatDisplayName, senderDisplayName } from '@/features/chat/display-name'
import { useActionMutation } from '@/hooks/use-action-mutation'
import { formatDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import { toApiError } from '@/lib/api-error'
import { ScheduleFields } from '@/features/send/schedule-fields'
import { useScheduleDraft } from '@/features/send/use-schedule-draft'

const PAGE_SIZE = 30
// The phone answers a history request later, through history sync. Poll for a
// while afterwards so the older messages show up without a reload.
const HISTORY_POLL_MS = 3_000
const HISTORY_POLL_WINDOW_MS = 30_000

function sortMessagesChronologically(messages: MessageInfo[]): MessageInfo[] {
  return [...messages].sort((left, right) => {
    return new Date(left.timestamp).getTime() - new Date(right.timestamp).getTime()
  })
}

function dayKey(timestamp: string): string {
  return new Date(timestamp).toDateString()
}

function repliedToId(message: MessageInfo): string | undefined {
  if (!message.context_metadata) return undefined
  try {
    return (JSON.parse(message.context_metadata) as { replied_to_id?: string }).replied_to_id
  } catch {
    return undefined
  }
}

function MessageBubble({
  message,
  quoted,
  deviceId,
  onReply,
}: {
  message: MessageInfo
  onReply: () => void
  /** The replied-to message; null when it is not on this page, undefined when not a reply. */
  quoted?: MessageInfo | null
  deviceId: string
}) {
  const hasMedia = message.media_type && message.media_type !== ''
  return (
    <div className={cn('gowa-message-line group flex items-center gap-1', message.is_from_me ? 'justify-end' : 'justify-start')}>
      {message.is_from_me && <Button type="button" variant="ghost" size="icon-sm" className="gowa-reply-action" aria-label="Reply to message" onClick={onReply}><Reply className="size-4" /></Button>}
      <div
        className={cn(
          'gowa-message-bubble min-w-0 max-w-[80%] rounded-xl border px-3 py-2 text-sm leading-relaxed sm:max-w-[74%]',
          message.is_from_me ? 'bg-bubble-out rounded-br-sm' : 'bg-bubble-in rounded-bl-sm',
        )}
      >
        {!message.is_from_me && (
          <p className="text-muted-foreground mb-0.5 text-xs font-semibold">
            {senderDisplayName(message)}
          </p>
        )}
        {quoted !== undefined && (
          <div className="border-primary/60 bg-background/50 mb-1 rounded-md border-l-2 px-2 py-1 text-xs">
            {quoted ? (
              <>
                <p className="text-muted-foreground font-mono">
                  {quoted.is_from_me ? 'You' : senderDisplayName(quoted)}
                </p>
                <p className="line-clamp-2 break-words">
                  {quoted.content || quoted.media_type || 'Message'}
                </p>
              </>
            ) : (
              <p className="text-muted-foreground italic">Reply to an earlier message</p>
            )}
          </div>
        )}
        {message.content && <FormattedText text={message.content} />}
        {hasMedia && <MessageMedia message={message} deviceId={deviceId} />}
        {message.reactions && message.reactions.length > 0 && (
          <p className="mt-1 text-xs">{message.reactions.map((r) => r.emoji).join(' ')}</p>
        )}
        <p className="text-muted-foreground mt-1 text-right text-[10px]">
          <time title={formatDate(message.timestamp)}>{compactChatTime(message.timestamp)}</time>
        </p>
      </div>
      {!message.is_from_me && <Button type="button" variant="ghost" size="icon-sm" className="gowa-reply-action" aria-label="Reply to message" onClick={onReply}><Reply className="size-4" /></Button>}
    </div>
  )
}

export function MessageView({
  chat,
  deviceId,
  onBack,
}: {
  chat: ChatInfo
  deviceId: string
  onBack: () => void
}) {
  const queryClient = useQueryClient()
  const connectionId = useConnection((state) => state.connectionId)
  const wsStatus = useWsStore(state => state.status)
  const messageList = useRef<HTMLDivElement>(null)
  const [search, setSearch] = useState('')
  const [mediaOnly, setMediaOnly] = useState(false)
  const [offset, setOffset] = useState(0)
  const [draft, setDraft] = useState('')
  const [attachment, setAttachment] = useState<File | null>(null)
  const [reply, setReply] = useState<MessageInfo | null>(null)
  const [showSearch, setShowSearch] = useState(false)
  const [showJump, setShowJump] = useState(false)
  const stickToBottom = useRef(true)
  const inputFile = useRef<HTMLInputElement>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const scrollAnchor = useRef<{ id: string; top: number } | null>(null)
  const [historyPollUntil, setHistoryPollUntil] = useState(0)
  const { draft: scheduleDraft, patch: patchSchedule, reset: resetSchedule } = useScheduleDraft()

  const filters = { search, mediaOnly, offset }
  const query = useQuery({
    queryKey: chatMessagesQueryKey(deviceId, chat.jid, filters, connectionId),
    queryFn: trackedQueryFn(connectionId, () =>
      getChatMessages(
        chat.jid,
        {
          search: search || undefined,
          media_only: mediaOnly || undefined,
          limit: PAGE_SIZE,
          offset,
        },
        deviceId,
      ),
    ),
    enabled: connectionId !== null,
    refetchInterval: () => Date.now() < historyPollUntil ? HISTORY_POLL_MS : offset === 0 ? THREAD_POLL_MS : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: offset === 0,
    refetchOnReconnect: offset === 0,
    placeholderData:
      connectionPlaceholder<Awaited<ReturnType<typeof getChatMessages>>>(connectionId),
  })

  // Keep the history page stationary, but still detect new arrivals on the head.
  const latestHead = useQuery({
    queryKey: ['chat-latest-head', deviceId, chat.jid, connectionId],
    queryFn: trackedQueryFn(connectionId, () => getChatMessages(chat.jid, { limit: 1 }, deviceId)),
    enabled: connectionId !== null && offset > 0,
    refetchInterval: THREAD_POLL_MS,
    refetchIntervalInBackground: false,
  })

  const messages = useMemo(
    () => sortMessagesChronologically(query.data?.data ?? []),
    [query.data?.data],
  )
  const messagesById = useMemo(
    () => new Map(messages.map((message) => [message.id, message])),
    [messages],
  )
  const total = query.data?.pagination.total ?? 0
  const newerCount = offset > 0 ? Math.max(0, (latestHead.data?.pagination.total ?? total) - total) : 0
  const responseChat = query.data?.chat_info
  const resolvedChat = responseChat?.jid === chat.jid ? responseChat : chat

  function getViewport() {
    return messageList.current?.querySelector<HTMLElement>('[data-slot="scroll-area-viewport"]')
  }

  useLayoutEffect(() => {
    const viewport = getViewport()
    if (!viewport) return
    stickToBottom.current = true
    scrollAnchor.current = null
    const onScroll = () => {
      stickToBottom.current = isNearBottom(viewport)
      if (stickToBottom.current) setShowJump(false)
      const top = viewport.getBoundingClientRect().top
      const anchor = Array.from(viewport.querySelectorAll<HTMLElement>('[data-message-id]'))
        .find(node => node.getBoundingClientRect().bottom > top)
      scrollAnchor.current = anchor?.dataset.messageId ? { id: anchor.dataset.messageId, top: anchor.getBoundingClientRect().top - top } : null
    }
    viewport.addEventListener('scroll', onScroll, { passive: true })
    return () => viewport.removeEventListener('scroll', onScroll)
  }, [chat.jid, offset, search, mediaOnly])

  useLayoutEffect(() => {
    const viewport = getViewport()
    if (!viewport || query.isPlaceholderData) return
    if (stickToBottom.current) {
      viewport.scrollTop = viewport.scrollHeight
      setShowJump(false)
    } else {
      const saved = scrollAnchor.current
      const anchor = saved && Array.from(viewport.querySelectorAll<HTMLElement>('[data-message-id]'))
        .find(node => node.dataset.messageId === saved.id)
      if (anchor && saved) viewport.scrollTop += anchor.getBoundingClientRect().top - viewport.getBoundingClientRect().top - saved.top
      if (offset === 0) setShowJump(true)
    }
  }, [messages, offset, query.isPlaceholderData])

  function jumpToLatest() {
    stickToBottom.current = true
    setShowJump(false)
    if (offset !== 0) setOffset(0)
    else {
      const viewport = getViewport()
      if (viewport) viewport.scrollTop = viewport.scrollHeight
    }
  }

  const sendMutation = useActionMutation(
    ({ message, file, replyId }: { message: string; file: File | null; replyId?: string }) => {
      assertActiveConnection(connectionId)
      if (useDeviceStore.getState().selectedDeviceId !== deviceId) throw new Error('Selected device changed')
      const common = { phone: chat.jid, reply_message_id: replyId, ...scheduleDraft }
      if (!file) return sendText({ ...common, message })
      const payload = { ...common, file, caption: message || undefined }
      if (file.type.startsWith('image/')) return sendImage(payload)
      if (file.type.startsWith('video/')) return sendVideo(payload)
      if (file.type.startsWith('audio/') && !message) return sendAudio(payload)
      return sendFile(payload)
    },
    {
      successMessage: (r) => (r.schedule_id ? r.status : 'Message sent'),
      onSuccess: (result, sent) => {
        setDraft(current => current.trim() === sent.message ? '' : current)
        setAttachment(current => current === sent.file ? null : current)
        setReply(current => current?.id === sent.replyId ? null : current)
        resetSchedule()
        if (!result.schedule_id) jumpToLatest()
        void queryClient.invalidateQueries({ queryKey: ['chat-messages', deviceId, chat.jid] })
        void queryClient.invalidateQueries({ queryKey: ['chats', deviceId] })
        void queryClient.invalidateQueries({ queryKey: ['chat-preview', deviceId, chat.jid] })
      },
    },
  )

  const replyTarget = (message: MessageInfo) => {
    const id = repliedToId(message)
    return id === undefined ? undefined : (messagesById.get(id) ?? null)
  }

  const historyMutation = useActionMutation(() => {
    assertActiveConnection(connectionId)
    if (useDeviceStore.getState().selectedDeviceId !== deviceId) throw new Error('Selected device changed')
    return requestChatHistory(chat.jid, PAGE_SIZE)
  }, {
    successMessage: 'Asked the phone for older messages; they appear once it answers',
    onSuccess: () => setHistoryPollUntil(Date.now() + HISTORY_POLL_WINDOW_MS),
  })

  const onSend = (event: FormEvent) => {
    event.preventDefault()
    if (!sendMutation.isPending && (draft.trim() || attachment)) sendMutation.mutate({ message: draft.trim(), file: attachment, replyId: reply?.id })
  }

  return (
    <div className="gowa-thread">
      <div className="gowa-thread-header">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            className="gowa-thread-back"
            variant="ghost"
            size="icon-sm"
            onClick={onBack}
            aria-label="Back to chats"
          >
            <ChevronLeft className="size-4" />
          </Button>
          <span className="gowa-chat-avatar" aria-hidden="true">
            {chatDisplayName(resolvedChat).slice(0, 1).toUpperCase()}
          </span>
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold">{chatDisplayName(resolvedChat)}</h2>
            <p className="text-muted-foreground truncate text-xs">{resolvedChat.jid}</p>
          </div>
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Search messages" aria-expanded={showSearch} onClick={() => { setShowSearch(!showSearch); if (showSearch) { setSearch(''); setMediaOnly(false); setOffset(0) } }}><Search className="size-4" /></Button>
          <ChatControls chat={resolvedChat} />
        </div>
      </div>

      {showSearch && <div className="gowa-thread-filter flex flex-wrap items-center gap-x-4 gap-y-2">
        <Input
          className="h-8 min-w-32 flex-1 sm:max-w-xs"
          aria-label="Search messages"
          placeholder="Search messages"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value)
            setOffset(0)
          }}
        />
        <label className="text-muted-foreground flex items-center gap-2 text-sm">
          <Switch
            checked={mediaOnly}
            onCheckedChange={(value) => {
              setMediaOnly(value)
              setOffset(0)
            }}
          />
          Media only
        </label>
      </div>}

      <div ref={messageList} className="gowa-message-region relative min-h-0 flex-1">
        <ScrollArea className="size-full p-3 sm:p-4">
          {query.isLoading ? (
            <div className="flex justify-center p-6">
              <Loader2 className="text-muted-foreground size-5 animate-spin" />
            </div>
          ) : query.error && !query.data ? (
            <p role="alert" className="text-muted-foreground p-4 text-sm">
              {toApiError(query.error).message}
            </p>
          ) : messages.length === 0 ? (
            <div className="text-muted-foreground flex flex-col gap-1 p-6 text-center text-sm">
              <p>No messages stored for this chat yet.</p>
              <p className="text-xs">
                Messages appear here as they are sent or received, and as WhatsApp history sync
                batches are processed after pairing. Contacts synced from your address book start
                without message history.
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {messages.map((message, index) => {
                const showDateSeparator =
                  index === 0 || dayKey(message.timestamp) !== dayKey(messages[index - 1].timestamp)
                return (
                  <div key={message.id} data-message-id={message.id} className="gowa-message-entry">
                    {showDateSeparator && (
                      <div className="flex justify-center py-1">
                        <span className="text-muted-foreground px-3 py-0.5 text-xs font-medium">
                          {new Date(message.timestamp).toLocaleDateString(undefined, {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                          })}
                        </span>
                      </div>
                    )}
                    <MessageBubble
                      message={message}
                      quoted={replyTarget(message)}
                      deviceId={deviceId}
                      onReply={() => { setReply(message); composer.current?.focus() }}
                    />
                  </div>
                )
              })}
            </div>
          )}
        </ScrollArea>
        {(showJump || newerCount > 0) && <Button type="button" className="gowa-jump-latest" size="icon" variant="outline" aria-label={newerCount > 0 ? `${newerCount} new messages, jump to latest` : "Jump to latest messages"} title={newerCount > 0 ? `${newerCount} new messages` : "Jump to latest messages"} onClick={jumpToLatest}><ArrowDown className="size-4" /></Button>}
      </div>

      <div className="text-muted-foreground flex flex-wrap items-center justify-between gap-1 border-t px-3 py-1.5 text-xs">
        <span>{query.error ? "Sync interrupted" : query.isPaused ? "Sync paused" : offset === 0 ? (wsStatus === "connected" ? "Live sync" : "Auto sync") : "Viewing history"} · {total} messages</span>
        <div className="flex gap-1">
          {total > 0 && offset + PAGE_SIZE >= total && (
            <Button
              variant="ghost"
              size="sm"
              disabled={historyMutation.isPending}
              onClick={() => historyMutation.mutate(undefined)}
            >
              <History className="size-4" />
              Fetch older from phone
            </Button>
          )}
          <Button
            variant="outline"
            size="sm"
            disabled={offset === 0}
            onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
          >
            Newer
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={offset + PAGE_SIZE >= total}
            onClick={() => setOffset(offset + PAGE_SIZE)}
          >
            Older
          </Button>
        </div>
      </div>

      {/* Inside the form so the schedule's native constraints gate Send. */}
      <form className="gowa-thread-composer flex flex-col gap-2" onSubmit={onSend}>
        <ScheduleFields draft={scheduleDraft} patch={patchSchedule} />
        {reply && <div className="gowa-reply-draft"><div className="min-w-0 flex-1"><strong className="text-xs">{reply.is_from_me ? 'You' : senderDisplayName(reply)}</strong><p className="truncate text-xs">{previewText(reply)}</p></div><Button type="button" variant="ghost" size="icon-sm" aria-label="Cancel reply" onClick={() => setReply(null)}><X className="size-4" /></Button></div>}
        {attachment && <div className="gowa-reply-draft"><Paperclip className="size-4" /><span className="min-w-0 flex-1 truncate text-sm">{attachment.name}</span><Button type="button" variant="ghost" size="icon-sm" aria-label="Remove attachment" onClick={() => setAttachment(null)}><X className="size-4" /></Button></div>}
        <div className="gowa-composer-line">
          <input type="file" ref={inputFile} hidden onChange={event => { setAttachment(event.target.files?.[0] ?? null); event.target.value = '' }} />
          <Button type="button" variant="ghost" size="icon" aria-label="Attach file" onClick={() => inputFile.current?.click()}><Paperclip className="size-5" /></Button>
          <textarea ref={composer} className="gowa-composer-input" rows={1}
            aria-label="Type a message" placeholder="Type a message" value={draft}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }}
          />
          <Button type="submit" size="icon" className="gowa-send-button" aria-label="Send message" disabled={sendMutation.isPending || (!draft.trim() && !attachment)}>
            {sendMutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Send className="size-4" />
            )}
          </Button>
        </div>
      </form>
    </div>
  )
}
