import { useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { getAutomation, resetAutomation, updateAutomation, type Automation } from '@/api/automation'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { toApiError } from '@/lib/api-error'
import { usePrivateQuery } from '@/lib/private-query'

type Field = {
  name: keyof Automation
  label: string
  type: 'toggle' | 'text' | 'number' | 'presence' | 'textarea'
  description?: string
  restart?: boolean
}

const groups: { label: string; fields: Field[] }[] = [
  {
    label: 'Messages and calls',
    fields: [
      {
        name: 'auto_mark_read',
        label: 'Automatically mark incoming messages as read',
        type: 'toggle',
      },
      { name: 'auto_reject_call', label: 'Automatically reject incoming calls', type: 'toggle' },
      {
        name: 'auto_download_media',
        label: 'Automatically download incoming media',
        type: 'toggle',
      },
      {
        name: 'ignore_status_media',
        label: 'Skip the automatic download of status images',
        type: 'toggle',
      },
      {
        name: 'account_validation',
        label: 'Check that recipients are registered on WhatsApp',
        type: 'toggle',
      },
      {
        name: 'auto_reply',
        label: 'Automatic reply',
        type: 'textarea',
        description: 'Leave this empty to disable automatic replies.',
      },
    ],
  },
  {
    label: 'Presence',
    fields: [
      {
        name: 'presence_on_connect',
        label: 'Presence on connect',
        type: 'presence',
        description:
          'Applies the next time a device connects. Available may pause notifications on the phone.',
      },
      {
        name: 'presence_pulse_enabled',
        label: 'Periodically set devices to available',
        type: 'toggle',
        restart: true,
      },
      {
        name: 'presence_pulse_interval',
        label: 'Time between presence updates',
        type: 'text',
        description: 'Use a duration such as 24h.',
        restart: true,
      },
      {
        name: 'presence_pulse_duration',
        label: 'Time spent available',
        type: 'text',
        description: 'Use a duration such as 5m.',
        restart: true,
      },
    ],
  },
  {
    label: 'History and integrations',
    fields: [
      {
        name: 'full_history_sync',
        label: 'Request full history on pairing',
        type: 'toggle',
        restart: true,
      },
      { name: 'full_history_days', label: 'Full history day limit', type: 'number', restart: true },
      {
        name: 'full_history_size_mb',
        label: 'Full history size limit (MB)',
        type: 'number',
        restart: true,
      },
      {
        name: 'webhook_all_device_receipts',
        label: 'Forward receipts from all linked devices',
        type: 'toggle',
      },
      {
        name: 'webhook_device_merge_global',
        label: 'Send to global and device webhook destinations',
        type: 'toggle',
      },
      {
        name: 'chatwoot_enabled',
        label: 'Enable Chatwoot',
        type: 'toggle',
        description: 'Configure the Chatwoot connection in your deployment or device settings.',
        restart: true,
      },
      { name: 'mcp_enabled', label: 'Enable MCP', type: 'toggle', restart: true },
    ],
  },
  {
    label: 'Global webhooks',
    fields: [
      {
        name: 'webhook_events',
        label: 'Global webhook event allowlist',
        type: 'text',
        description: 'Enter comma-separated values. An empty list applies no filter.',
      },
      {
        name: 'webhook_ignore_jids',
        label: 'Addresses excluded from global webhooks',
        type: 'text',
        description: 'Enter comma-separated values. An empty list applies no filter.',
      },
    ],
  },
  {
    label: 'Chatwoot behavior',
    fields: [
      {
        name: 'chatwoot_forward_rest_sends',
        label: 'Mirror REST text and file sends',
        type: 'toggle',
      },
      { name: 'chatwoot_forward_edits', label: 'Mirror WhatsApp message edits', type: 'toggle' },
      {
        name: 'chatwoot_forward_deletes',
        label: 'Mirror WhatsApp deletions as notes',
        type: 'toggle',
      },
      { name: 'chatwoot_message_read', label: 'Sync read status', type: 'toggle' },
      {
        name: 'chatwoot_message_delete',
        label: 'Sync deletions in both directions',
        type: 'toggle',
      },
      {
        name: 'chatwoot_revoke_on_delete',
        label: 'Revoke WhatsApp messages deleted in Chatwoot',
        type: 'toggle',
      },
      { name: 'chatwoot_sign_msg', label: 'Sign replies with the agent name', type: 'toggle' },
      { name: 'chatwoot_sign_delimiter', label: 'Reply signature separator', type: 'textarea' },
      {
        name: 'chatwoot_reopen_conversation',
        label: 'Reopen resolved conversations',
        type: 'toggle',
      },
      {
        name: 'chatwoot_conversation_pending',
        label: 'Start new conversations as pending',
        type: 'toggle',
      },
      {
        name: 'chatwoot_events',
        label: 'Chatwoot event allowlist',
        type: 'text',
        description:
          'Enter comma-separated names. An empty list uses the global webhook allowlist.',
      },
      {
        name: 'chatwoot_ignore_jids',
        label: 'Addresses excluded from Chatwoot',
        type: 'text',
        description: 'Enter comma-separated values. An empty list applies no filter.',
      },
    ],
  },
]

export function AutomationCard() {
  const query = usePrivateQuery({ queryKey: ['automation'], queryFn: getAutomation, retry: false })
  const [draft, setDraft] = useState<Partial<Automation>>({})
  const [pending, setPending] = useState(false)
  const data = query.data

  function change<K extends keyof Automation>(name: K, value: Automation[K]) {
    setDraft((previous) => {
      const next = { ...previous }
      if (value === data?.saved[name]) delete next[name]
      else next[name] = value
      return next
    })
  }

  async function save(reset = false) {
    setPending(true)
    try {
      if (reset) await resetAutomation()
      else await updateAutomation(draft)
      setDraft({})
      await query.refetch()
      toast.success(reset ? 'Deployment defaults restored' : 'Automation settings saved')
    } catch (error) {
      toast.error(toApiError(error).message)
    } finally {
      setPending(false)
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void save()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>WhatsApp Automation</CardTitle>
        <CardDescription>These settings apply to every device on this GOWA server.</CardDescription>
      </CardHeader>
      <CardContent>
        {query.isPending && <p role="status">Loading automation settings…</p>}
        {query.error && (
          <p className="text-muted-foreground text-sm" role="alert">
            {toApiError(query.error).status === 404
              ? 'Automation editing requires the custom backend with Basic Auth configured.'
              : toApiError(query.error).message}
          </p>
        )}
        {data && (
          <form className="space-y-6" onSubmit={submit}>
            {groups.map(({ label, fields }) => (
              <fieldset key={label} className="space-y-3" disabled={pending}>
                <legend className="mb-2 text-sm font-semibold">{label}</legend>
                {fields.map((field) => {
                  const id = `automation-${field.name}`
                  const value = draft[field.name] ?? data.saved[field.name]
                  const labelText = field.label
                  return (
                    <div key={field.name} className="space-y-1">
                      {field.type === 'toggle' ? (
                        <div className="flex items-center gap-2">
                          <input
                            id={id}
                            type="checkbox"
                            checked={Boolean(value)}
                            onChange={(event) => change(field.name, event.currentTarget.checked)}
                          />
                          <Label htmlFor={id}>{labelText}</Label>
                        </div>
                      ) : (
                        <>
                          <Label htmlFor={id}>{labelText}</Label>
                          {field.type === 'textarea' ? (
                            <Textarea
                              id={id}
                              value={String(value)}
                              onChange={(event) => change(field.name, event.currentTarget.value)}
                            />
                          ) : field.type === 'presence' ? (
                            <select
                              id={id}
                              className="border-input bg-background h-9 w-full rounded-md border px-3 text-sm"
                              value={String(value)}
                              onChange={(event) => change(field.name, event.currentTarget.value)}
                            >
                              <option value="available">Available</option>
                              <option value="unavailable">Unavailable</option>
                              <option value="none">Leave presence unchanged</option>
                            </select>
                          ) : (
                            <Input
                              id={id}
                              required={
                                field.type === 'number' || field.name.startsWith('presence_pulse_')
                              }
                              type={field.type}
                              min={field.type === 'number' ? 1 : undefined}
                              max={field.type === 'number' ? 4294967295 : undefined}
                              value={String(value)}
                              onChange={(event) =>
                                change(
                                  field.name,
                                  field.type === 'number'
                                    ? event.currentTarget.valueAsNumber
                                    : event.currentTarget.value,
                                )
                              }
                            />
                          )}
                        </>
                      )}
                      {(field.description || field.restart) && (
                        <p className="text-muted-foreground text-xs">
                          {field.description}{' '}
                          {field.restart &&
                            (data.saved[field.name] !== data.active[field.name]
                              ? `Restart pending. Current value: ${String(data.active[field.name])}.`
                              : 'Applies after a server restart.')}
                        </p>
                      )}
                    </div>
                  )
                })}
              </fieldset>
            ))}
            <div className="flex flex-wrap gap-2">
              <Button type="submit" disabled={pending || Object.keys(draft).length === 0}>
                Save changes
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={() => {
                  if (
                    window.confirm('Clear all dashboard overrides and use the deployment defaults?')
                  )
                    void save(true)
                }}
              >
                Restore deployment defaults
              </Button>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  )
}
