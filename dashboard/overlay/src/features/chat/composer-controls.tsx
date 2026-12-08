import { useEffect, useRef, useState, type RefObject } from 'react'
import { CalendarClock, FileText, Image, Mic, Plus, Send, Smile, Square, Sticker, X, Loader2, Music } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { formatBytes } from '@/lib/format'

export type AttachmentKind = 'image' | 'video' | 'file' | 'audio' | 'sticker' | 'voice'
export type Attachment = { file: File; kind: AttachmentKind }
export function attachmentKind(file: Pick<File, 'type' | 'name'>): AttachmentKind {
  if (file.type.startsWith('audio/')) return 'audio'
  if (file.type.startsWith('image/') || /\.(png|jpe?g|gif|webp)$/i.test(file.name)) return 'image'
  if (file.type.startsWith('video/') || /\.(mp4|mov|webm)$/i.test(file.name)) return 'video'
  if (/\.(mp3|ogg|opus|wav|m4a|aac)$/i.test(file.name)) return 'audio'
  return 'file'
}
export function recordingMime(supported: (type: string) => boolean) {
  return ['audio/ogg;codecs=opus', 'audio/webm;codecs=opus', 'audio/mp4'].find(supported)
}
export function recordingExtension(type: string) {
  return type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm'
}
const groups = [
  ['Smileys', '😀 😃 😄 😁 😆 😅 😂 🤣 😊 🙂 🙃 😉 😌 😍 🥰 😘 😋 😜 🤪 🤨 🧐 🤓 😎 🥳 😏 😒 😞 😔 😢 😭 😤 😡 🤯 😳 🥺 😱 😴 🤔 🫠 🤫 🤭 🫡 🤗 🙄 😬 💀'],
  ['Hands', '👋 🤚 ✋ 🖐️ 👌 🤌 🤏 ✌️ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 🫶 👐 🤝 🙏 💪 🫰'],
  ['Hearts', '❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❤️‍🔥 💖 💕 💗 💓 💞 💝 ✨ ⭐ 🌟 🔥 💯 ✅ ❌ ❗ ❓ 🎉 🎊 🎁'],
  ['Animals & food', '🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐸 🐵 🐥 🐧 🦋 🌸 🌹 🌻 🌈 ☀️ 🌙 🍎 🍓 🍉 🍕 🍔 🍟 🍜 🍚 🍰 ☕ 🧋'],
  ['Activities', '⚽ 🏀 🎮 🎧 🎵 🎶 📸 🎬 🚗 🏍️ ✈️ 🚆 🏠 🏝️ 🗻 🏖️ 💻 📱 💡 📌 📍 ⏰ 🛒 💸 💎']
] as const

export function AttachmentPreview({ attachment, onRemove, disabled }: { attachment: Attachment; onRemove: () => void; disabled: boolean }) {
  const [url, setUrl] = useState('')
  const { file, kind } = attachment
  useEffect(() => {
    const next = URL.createObjectURL(file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [file])
  return <div className="gowa-media-preview">
    <div className="flex items-center gap-2"><strong className="flex-1 truncate text-sm">{kind === 'voice' ? 'Voice note' : kind === 'sticker' ? 'Sticker preview' : file.name}</strong><span className="text-muted-foreground text-xs">{formatBytes(file.size)}</span><Button type="button" variant="ghost" size="icon-sm" disabled={disabled} aria-label="Remove attachment" onClick={onRemove}><X /></Button></div>
    {url && (kind === 'image' || kind === 'sticker' ? <img src={url} alt="Attachment preview" /> : kind === 'video' ? <video src={url} controls /> : kind === 'audio' || kind === 'voice' ? <audio src={url} controls /> : <div className="flex items-center gap-2 text-sm"><FileText /> {file.name}</div>)}
  </div>
}
export function ComposerControls({ draft, setDraft, attachment, setAttachment, input, busy, scheduleOpen, toggleSchedule }: {
  draft: string; setDraft: (value: string) => void; attachment: Attachment | null; setAttachment: (value: Attachment | null) => void;
  input: RefObject<HTMLTextAreaElement | null>; busy: boolean; scheduleOpen: boolean; toggleSchedule: () => void
}) {
  const picker = useRef<HTMLInputElement>(null)
  const kind = useRef<AttachmentKind | 'auto'>('auto')
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const alive = useRef(true)
  const cancelled = useRef(false)
  const [recording, setRecording] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [seconds, setSeconds] = useState(0)
  const [error, setError] = useState('')
  const [menu, setMenu] = useState(false)
  const [group, setGroup] = useState(0)
  const noCaption = attachment?.kind === 'sticker' || attachment?.kind === 'voice' || attachment?.kind === 'audio'
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      cancelled.current = true
      const active = recorder.current
      if (active && active.state !== 'inactive') active.stop()
      stream.current?.getTracks().forEach(track => track.stop())
    }
  }, [])
  useEffect(() => {
    if (!recording) return
    const start = Date.now()
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250)
    return () => window.clearInterval(timer)
  }, [recording])
  function selectFile(next: AttachmentKind | 'auto', accept: string) {
    kind.current = next
    setMenu(false)
    if (picker.current) { picker.current.accept = accept; picker.current.click() }
  }
  async function startRecording() {
    setError('')
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setError('Microphone recording requires HTTPS or localhost and a compatible browser.'); return
    }
    setRequesting(true); cancelled.current = false
    try {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current || cancelled.current) { mic.getTracks().forEach(track => track.stop()); return }
      stream.current = mic
      const mime = recordingMime(type => MediaRecorder.isTypeSupported(type))
      const active = mime ? new MediaRecorder(mic, { mimeType: mime }) : new MediaRecorder(mic)
      recorder.current = active
      const chunks: Blob[] = []
      active.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      active.onerror = () => {
        cancelled.current = true
        if (active.state !== 'inactive') active.stop()
        mic.getTracks().forEach(track => track.stop())
        if (alive.current) { setRecording(false); setError('Recording failed. Try again.') }
      }
      active.onstop = () => {
        mic.getTracks().forEach(track => track.stop())
        recorder.current = null; stream.current = null
        if (!alive.current) return
        setRecording(false)
        if (cancelled.current || !chunks.length) return
        const type = active.mimeType || chunks[0].type || 'audio/webm'
        setAttachment({ kind: 'voice', file: new File(chunks, 'voice-note.' + recordingExtension(type), { type }) })
      }
      active.start(); setSeconds(0); setRecording(true)
    } catch {
      stream.current?.getTracks().forEach(track => track.stop()); stream.current = null
      if (alive.current) setError('Could not access the microphone. Check browser permissions.')
    } finally { if (alive.current) setRequesting(false) }
  }
  function stopRecording(cancel: boolean) {
    cancelled.current = cancel
    if (recorder.current?.state === 'recording') recorder.current.stop()
  }
  function insertEmoji(emoji: string) {
    const start = input.current?.selectionStart ?? draft.length
    const end = input.current?.selectionEnd ?? start
    setDraft(draft.slice(0, start) + emoji + draft.slice(end))
    requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(start + emoji.length, start + emoji.length) })
  }
  return <>
    {error && <p role="alert" className="text-destructive text-xs">{error}</p>}
    <input type="file" ref={picker} hidden onChange={event => {
      const file = event.target.files?.[0]
      if (file) setAttachment({ file, kind: kind.current === 'auto' ? attachmentKind(file) : kind.current })
      event.target.value = ''
    }} />
    {recording ? <div className="gowa-recording"><Button type="button" variant="ghost" size="icon" aria-label="Discard recording" onClick={() => stopRecording(true)}><X /></Button><span className="gowa-record-dot" /><span className="tabular-nums">{Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}</span><div className="gowa-record-wave" aria-hidden="true">{Array.from({length: 15}, (_, i) => <i key={i} style={{animationDelay: (i % 5) * 90 + 'ms'}} />)}</div><Button type="button" size="icon" aria-label="Finish recording" onClick={() => stopRecording(false)}><Square className="size-4" /></Button></div> :
    <div className="gowa-composer-line">
      <Popover open={menu} onOpenChange={setMenu}><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon" disabled={busy || requesting} aria-label="Attach media" title="Attach media"><Plus className="size-6" /></Button></PopoverTrigger>
        <PopoverContent side="top" align="start" className="gowa-attach-menu">
          {([{label:'Photos & videos', icon: Image, action: () => selectFile('auto','image/*,video/*')}, {label:'Document', icon: FileText, action: () => selectFile('file','*/*')}, {label:'Audio', icon: Music, action: () => selectFile('audio','audio/*')}, {label:'Create sticker', icon: Sticker, action: () => selectFile('sticker','image/*')}, {label:'Schedule message', icon: CalendarClock, action: () => { setMenu(false); toggleSchedule() }}]).map(({label, icon: Icon, action}) => <button type="button" key={label} onClick={action}><Icon className="size-5" />{label}</button>)}
        </PopoverContent>
      </Popover>
      <Popover><PopoverTrigger asChild><Button type="button" variant="ghost" size="icon" disabled={busy || requesting || noCaption} aria-label="Emoji picker" title="Emoji"><Smile className="size-5" /></Button></PopoverTrigger>
        <PopoverContent side="top" align="start" className="gowa-emoji-popover"><div className="gowa-emoji-tabs">{groups.map(([label, values], i) => <button type="button" key={label} title={label} aria-label={label} aria-pressed={i === group} onClick={() => setGroup(i)}>{values.split(' ')[0]}</button>)}</div><p className="text-muted-foreground text-xs px-1 py-2">{groups[group][0]}</p><div className="gowa-emoji-grid">{groups[group][1].split(' ').map(emoji => <button type="button" key={emoji} onClick={() => insertEmoji(emoji)}>{emoji}</button>)}</div></PopoverContent>
      </Popover>
      <textarea ref={input} className="gowa-composer-input" rows={1} aria-label="Type a message" placeholder={noCaption ? 'Ready to send' : attachment ? 'Add a caption' : 'Type a message'} value={noCaption ? '' : draft} disabled={busy || requesting || noCaption}
        onChange={event => setDraft(event.target.value)}
        onPaste={event => { if (busy) return; const file = Array.from(event.clipboardData.files)[0]; if (file) { event.preventDefault(); setAttachment({file, kind: attachmentKind(file)}) } }}
        onKeyDown={event => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit() } }} />
      <Button type="button" variant="ghost" size="icon" className="gowa-schedule-button" aria-label="Schedule message" aria-pressed={scheduleOpen} onClick={toggleSchedule} disabled={busy || requesting}><CalendarClock className="size-4" /></Button>
      {!draft.trim() && !attachment ? <Button type="button" size="icon" className="gowa-send-button" aria-label="Record voice note" disabled={busy || requesting} onClick={() => void startRecording()}>{requesting ? <Loader2 className="animate-spin" /> : <Mic className="size-5" />}</Button> :
      <Button type="submit" size="icon" className="gowa-send-button" aria-label="Send message" disabled={busy || requesting}>{busy ? <Loader2 className="animate-spin" /> : <Send className="size-4" />}</Button>}
    </div>}
  </>
}
