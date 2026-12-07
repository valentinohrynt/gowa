import { describe, expect, it } from 'vitest'
import { assemblePath, endpoints, requiresConfirmation } from '@/api/openapi'

describe('API Explorer contract', () => {
  it('includes the fork’s operator endpoints', () => {
    const paths = endpoints.map(({ method, path }) => `${method} ${path}`)
    expect(paths).toEqual(
      expect.arrayContaining([
        'patch /app/automation',
        'post /chat/{chat_jid}/read',
        'get /call/logs',
        'post /message/{message_id}/pin',
        'post /user/block',
        'get /send/schedules/{schedule_id}',
        'post /chatwoot/sync',
        'post /send/interactive',
      ]),
    )
    expect(paths).not.toContain('post /chatwoot/webhook')
  })

  it('encodes path fields and prevents dot path traversal', () => {
    expect(assemblePath('/chat/{chat_jid}/read', { chat_jid: '123/456@g.us' })).toBe(
      '/chat/123%2F456%40g.us/read',
    )
    expect(() => assemblePath('/chat/{chat_jid}/read', { chat_jid: '..' })).toThrow()
    expect(() => assemblePath('/chat/{chat_jid}/read', {})).toThrow()
  })

  it('confirms mutations, including legacy GET login', () => {
    const login = endpoints.find(({ path }) => path === '/app/login')!
    const health = endpoints.find(({ path }) => path === '/health')!
    expect(requiresConfirmation(login)).toBe(true)
    expect(requiresConfirmation(health)).toBe(false)
  })
})
