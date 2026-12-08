import { describe, expect, it } from 'vitest'
import { attachmentKind, recordingExtension, recordingMime } from './composer-controls'
describe('chat media', () => {
  it('routes files by type or fallback filename', () => {
    expect(attachmentKind({type:'image/png',name:'photo.png'})).toBe('image')
    expect(attachmentKind({type:'',name:'clip.MP4'})).toBe('video')
    expect(attachmentKind({type:'audio/webm',name:'clip.webm'})).toBe('audio')
    expect(attachmentKind({type:'application/pdf',name:'doc.pdf'})).toBe('file')
  })
  it('selects supported recording format', () => {
    expect(recordingMime(type => type.includes('webm'))).toBe('audio/webm;codecs=opus')
    expect(recordingMime(() => false)).toBeUndefined()
    expect(recordingExtension('audio/ogg;codecs=opus')).toBe('ogg')
    expect(recordingExtension('audio/mp4')).toBe('m4a')
  })
})
