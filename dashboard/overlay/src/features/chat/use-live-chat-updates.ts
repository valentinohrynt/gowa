import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { onWsEvent } from '@/lib/events'
import { useWsStore } from '@/lib/ws'
import { useConnection } from '@/stores/connection'
import { useDeviceStore } from '@/stores/device'

/** The list stays mounted while the conversation is open, including on mobile.
 * One subscription refreshes only the selected device's active queries.
 * The backend emits a payload-free signal after storage writes; REST remains
 * the source of truth and the existing polling handles missed notifications.
 */
export function useLiveChatUpdates(deviceId: string, connectionId: string | null) {
  const queryClient = useQueryClient()
  useEffect(() => {
    if (!connectionId) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => {
      if (useConnection.getState().connectionId !== connectionId ||
          useDeviceStore.getState().selectedDeviceId !== deviceId) return
      for (const key of ['chats', 'chat-messages', 'chat-latest-head']) {
        void queryClient.invalidateQueries({ queryKey: [key, deviceId], refetchType: 'active',
          predicate: query => query.queryKey[query.queryKey.length - 1] === connectionId })
      }
    }
    const schedule = () => {
      // Coalesce a burst, without postponing a busy conversation indefinitely.
      if (timer !== undefined) return
      timer = setTimeout(() => { timer = undefined; refresh() }, 60)
    }
    const unsubscribe = onWsEvent(event => {
      if ((event.code as string) === 'CHAT_CHANGED') schedule()
    })
    const unsubscribeStatus = useWsStore.subscribe((state, previous) => {
      if (state.status === 'connected' && previous.status !== 'connected') schedule()
    })
    return () => {
      unsubscribe()
      unsubscribeStatus()
      if (timer !== undefined) clearTimeout(timer)
    }
  }, [connectionId, deviceId, queryClient])
}
