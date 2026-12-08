import { describe, expect, it } from 'vitest'
import { compactChatTime, isNearBottom, previewText } from './live-chat'

describe('live chat presentation', () => {
  it('preserves sender and media context in previews', () => {
    expect(previewText({content: ' Hi\n there ', media_type: '', is_from_me: true})).toBe('You: Hi there')
    expect(previewText({content: '', media_type: 'image', is_from_me: false})).toBe('image')
  })
  it('only follows new messages when the user is near the bottom', () => {
    expect(isNearBottom({scrollHeight: 1000, clientHeight: 400, scrollTop: 550})).toBe(true)
    expect(isNearBottom({scrollHeight: 1000, clientHeight: 400, scrollTop: 100})).toBe(false)
  })
  it('handles invalid timestamps', () => expect(compactChatTime('invalid')).toBe(''))
})
