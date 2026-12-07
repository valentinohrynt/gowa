import { http, results } from '@/lib/http'

export interface Automation {
  auto_mark_read: boolean
  auto_reply: string
  auto_reject_call: boolean
  auto_download_media: boolean
  ignore_status_media: boolean
  account_validation: boolean
  presence_on_connect: string
  webhook_all_device_receipts: boolean
  webhook_device_merge_global: boolean
  presence_pulse_enabled: boolean
  presence_pulse_interval: string
  presence_pulse_duration: string
  full_history_sync: boolean
  full_history_days: number
  full_history_size_mb: number
  chatwoot_enabled: boolean
  mcp_enabled: boolean
  chatwoot_forward_rest_sends: boolean
  chatwoot_forward_edits: boolean
  chatwoot_forward_deletes: boolean
  chatwoot_message_read: boolean
  chatwoot_message_delete: boolean
  chatwoot_revoke_on_delete: boolean
  chatwoot_sign_msg: boolean
  chatwoot_sign_delimiter: string
  chatwoot_reopen_conversation: boolean
  chatwoot_conversation_pending: boolean
  chatwoot_events: string
  chatwoot_ignore_jids: string
  webhook_events: string
  webhook_ignore_jids: string
}

export interface AutomationState {
  saved: Automation
  active: Automation
}

const path = '/app/automation'

export function getAutomation() {
  return results<AutomationState>(http.get(path))
}

export function updateAutomation(patch: Partial<Automation>) {
  return results<AutomationState>(http.patch(path, patch))
}

export function resetAutomation() {
  return results<AutomationState>(http.delete(path))
}
