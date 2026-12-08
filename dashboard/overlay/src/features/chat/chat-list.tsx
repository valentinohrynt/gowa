import { useDeferredValue, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Search, SquarePen } from 'lucide-react'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { getChatMessages, listChats, type ChatInfo } from '@/api/chat'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { chatListQueryKey } from '@/features/chat/device-scope'
import { chatDisplayName } from '@/features/chat/display-name'
import { isZeroTime } from '@/lib/format'
import { connectionPlaceholder, trackedQueryFn } from '@/lib/private-query'
import { toApiError } from '@/lib/api-error'
import { useConnection } from '@/stores/connection'
import { CHAT_LIST_POLL_MS, compactChatTime, previewText } from '@/features/chat/live-chat'
import { useLiveChatUpdates } from '@/features/chat/use-live-chat-updates'
import { useWsStore } from '@/lib/ws'

const PAGE_SIZE = 25

function ChatRow({ chat, deviceId, selected, onSelect }: {
  chat: ChatInfo
  deviceId: string
  selected: boolean
  onSelect: () => void
}) {
  const connectionId = useConnection((state) => state.connectionId)
  // The list API exposes timestamps, not message previews. Fetch one message
  // per visible conversation, then reuse it until that conversation changes.
  const latest = useQuery({
    queryKey: ['chat-preview', deviceId, chat.jid, chat.last_message_time, chat.updated_at, connectionId],
    queryFn: trackedQueryFn(connectionId, () => getChatMessages(chat.jid, { limit: 1 }, deviceId)),
    enabled: connectionId !== null && !isZeroTime(chat.last_message_time),
    staleTime: 60_000,
    gcTime: 120_000,
    placeholderData: connectionPlaceholder<Awaited<ReturnType<typeof getChatMessages>>>(connectionId),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const name = chatDisplayName(chat)
  const hue = Array.from(chat.jid).reduce((sum, char) => sum + char.charCodeAt(0), 0) % 360
  const message = latest.data?.data?.[0]
  return (
    <button type="button" onClick={onSelect} className="gowa-chat-row"
      data-selected={selected} aria-pressed={selected}>
      <span className="gowa-chat-avatar" style={{ background: `hsl(${hue} 45% 46% / .16)` }} aria-hidden="true">
        {name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-semibold">{name}</span>
          {!isZeroTime(chat.last_message_time) && <time className="gowa-chat-time shrink-0" dateTime={chat.last_message_time}>{compactChatTime(chat.last_message_time)}</time>}
        </span>
        <span className="gowa-chat-preview block truncate">
          {message ? previewText(message) : latest.isFetching ? 'Loading preview…' : isZeroTime(chat.last_message_time) ? 'No messages yet' : 'Open conversation'}
        </span>
      </span>
    </button>
  )
}

export function ChatList({ deviceId, selectedJid, onSelect }: {
  deviceId: string
  selectedJid: string | null
  onSelect: (chat: ChatInfo) => void
}) {
  const connectionId = useConnection((state) => state.connectionId)
  useLiveChatUpdates(deviceId, connectionId)
  const wsStatus = useWsStore(state => state.status)
  const [search, setSearch] = useState('')
  const deferredSearch = useDeferredValue(search)
  const [hasMedia, setHasMedia] = useState(false)
  const [offset, setOffset] = useState(0)
  const [newChatOpen, setNewChatOpen] = useState(false)
  const [phone, setPhone] = useState('')
  const digits = phone.replace(/[\s()+-]/g, '')
  const validPhone = /^[1-9]\d{6,14}$/.test(digits)
  const filters = { search: deferredSearch, hasMedia, offset }
  const query = useQuery({
    queryKey: chatListQueryKey(deviceId, filters, connectionId),
    queryFn: trackedQueryFn(connectionId, () => listChats({
      search: deferredSearch || undefined, has_media: hasMedia || undefined, limit: PAGE_SIZE, offset,
    }, deviceId)),
    enabled: connectionId !== null,
    refetchInterval: CHAT_LIST_POLL_MS,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: 'always',
    refetchOnReconnect: 'always',
    placeholderData: connectionPlaceholder<Awaited<ReturnType<typeof listChats>>>(connectionId),
  })
  const chats = query.data?.data ?? []
  const total = query.data?.pagination.total ?? 0
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="gowa-chat-list-header">
        <div className="flex items-center justify-between gap-2">
          <div><h1 className="gowa-chat-title">Chats</h1><p className="gowa-subtitle">Your conversations</p></div>
          <Dialog open={newChatOpen} onOpenChange={setNewChatOpen}>
            <DialogTrigger asChild><Button variant="ghost" size="icon" className="gowa-compose-new" aria-label="New message" title="New message"><SquarePen className="size-5" /></Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>New conversation</DialogTitle><DialogDescription>Enter a WhatsApp number with its country code, without a leading zero.</DialogDescription></DialogHeader>
              <form className="grid gap-3" onSubmit={event => {
                event.preventDefault()
                if (!validPhone) return
                const jid = digits + '@s.whatsapp.net'
                onSelect(chats.find(chat => chat.jid === jid) ?? { jid, name: '+' + digits, last_message_time: '', created_at: '', updated_at: '', ephemeral_expiration: 0, archived: false })
                setPhone('')
                setNewChatOpen(false)
              }}>
                <Input type="tel" autoComplete="tel" aria-label="WhatsApp phone number" placeholder="+62 812 3456 7890" value={phone} onChange={event => setPhone(event.target.value)} required />
                <Button type="submit" disabled={!validPhone}>Open chat</Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        <div className="relative">
          <Search className="text-muted-foreground pointer-events-none absolute top-3 left-3 size-4" />
          <Input className="gowa-search h-10 pl-9" aria-label="Search chats" placeholder="Search conversations"
            value={search} onChange={(event) => { setSearch(event.target.value); setOffset(0) }} />
        </div>
        <div className="gowa-chat-tabs" aria-label="Filter conversations">
          <button type="button" aria-pressed={!hasMedia} onClick={() => { setHasMedia(false); setOffset(0) }}>All chats</button>
          <button type="button" aria-pressed={hasMedia} onClick={() => { setHasMedia(true); setOffset(0) }}>With media</button>
        </div>
      </div>
      <ScrollArea className="min-h-0 flex-1">
        {query.isLoading ? <div className="gowa-chat-skeleton" aria-label="Loading chats">{Array.from({length: 7}, (_, i) => <div key={i}><i /><span /></div>)}</div>
          : query.error && !query.data ? <p role="alert" className="text-muted-foreground p-4 text-sm">{toApiError(query.error).message}</p>
          : chats.length === 0 ? <p className="text-muted-foreground p-6 text-center text-sm">No chats found</p>
          : <ul className="gowa-chat-rows">{chats.map(chat => <li key={chat.jid}>
              <ChatRow chat={chat} deviceId={deviceId} selected={selectedJid === chat.jid} onSelect={() => onSelect(chat)} />
            </li>)}</ul>}
      </ScrollArea>
      <div className="gowa-chat-list-footer">
        <span className="flex items-center gap-1.5"><i className="gowa-sync-dot" data-offline={Boolean(query.error || query.isPaused)} />{query.error || query.isPaused ? 'Sync paused' : query.isLoading ? 'Syncing…' : wsStatus === 'connected' ? 'Live sync' : 'Auto sync'} · {total}</span>
        <div className="flex gap-1">
          <Button variant="ghost" size="icon-sm" aria-label="Previous chats" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}><ChevronLeft className="size-4" /></Button>
          <Button variant="ghost" size="icon-sm" aria-label="More chats" disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)}><ChevronRight className="size-4" /></Button>
        </div>
      </div>
    </div>
  )
}
