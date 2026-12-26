// Two extras beside the message box: add a photo, and speak an answer.
//
// Photo: upload, paste or the camera. It is shrunk in the browser and sent with the message; the
// picture itself goes to Chiron.
// Mic: speech becomes text on this computer, with a small Whisper model run by transformers.js.
// The audio never leaves the computer and isn't kept once it is text. The text lands in the box,
// where it can be edited before sending.

import { useEffect, useRef, useState } from 'react'

const MAX_SIDE = 1568
const MODEL_SIZE = 'about 47 MB' // measured 2026-12-25: 40.8 MB of whisper-tiny.en model files (Hugging Face) + 5.7 MB for transformers.js and its engine (jsDelivr)
const KEY = 'chiron-speech-ok'

// Shrink a picture and return it as a JPEG data URL.
export async function shrink(source) {
  const bmp = await createImageBitmap(source)
  const k = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.85)
}
// A pasted picture, if the paste holds one.
export const pastedImage = (e) => [...(e.clipboardData?.items ?? [])].find((i) => i.kind === 'file' && i.type.startsWith('image/'))?.getAsFile() ?? null

let worker = null
let seq = 0
const getWorker = () => (worker ??= new Worker(new URL('./whisper.worker.js', import.meta.url), { type: 'module' }))
function ask(msg, onProgress) {
  const w = getWorker()
  const id = ++seq
  return new Promise((resolve, reject) => {
    const on = (e) => {
      if (e.data.id !== id) return
      if (e.data.type === 'progress') return onProgress?.(e.data)
      w.removeEventListener('message', on)
      e.data.type === 'error' ? reject(new Error(e.data.message)) : resolve(e.data)
    }
    w.addEventListener('message', on)
    w.postMessage({ id, ...msg }, msg.audio ? [msg.audio.buffer] : [])
  })
}
// Recorded sound to the 16 kHz mono numbers Whisper takes.
async function toSamples(blob) {
  const ctx = new AudioContext({ sampleRate: 16000 })
  try {
    const buf = await ctx.decodeAudioData(await blob.arrayBuffer())
    const out = new Float32Array(buf.length)
    for (let ch = 0; ch < buf.numberOfChannels; ch++) {
      const d = buf.getChannelData(ch)
      for (let i = 0; i < d.length; i++) out[i] += d[i] / buf.numberOfChannels
    }
    return out
  } finally {
    ctx.close()
  }
}

// photo / setPhoto: a data URL waiting to be sent. onText(text, speech): spoken words for the box.
// timings: this is speaking practice, so also keep when each word was said.
export default function Attach({ photo, setPhoto, onText, timings = false, disabled = false }) {
  const file = useRef(null)
  const [menu, setMenu] = useState(false)
  const [cam, setCam] = useState(false)
  const [mic, setMic] = useState('idle') // idle | asking | loading | recording | working
  const [note, setNote] = useState('')
  const rec = useRef(null)

  const take = async (f) => {
    if (!f) return
    try {
      setPhoto(await shrink(f))
      setNote('')
    } catch {
      setNote('That file isn’t a picture I can open.')
    }
  }

  const record = async () => {
    let stream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    } catch {
      setMic('idle')
      return setNote('The microphone is blocked. Allow it for this page in your browser, then try again.')
    }
    const chunks = []
    const r = new MediaRecorder(stream)
    r.ondataavailable = (e) => e.data.size && chunks.push(e.data)
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop())
      setMic('working')
      setNote('Turning your words into text, on this computer…')
      try {
        const audio = await toSamples(new Blob(chunks, { type: r.mimeType }))
        chunks.length = 0 // the recording is not kept
        const out = await ask({ type: 'transcribe', audio, words: timings })
        setNote(out.text ? 'Check the text, change anything, then send.' : 'I didn’t catch any words. Try again a little closer to the mic.')
        if (out.text) onText(out.text, { spoken: true, ...(timings && out.words ? { words: out.words } : {}) })
      } catch (err) {
        setNote(`That didn’t work: ${err.message}`)
      }
      setMic('idle')
    }
    rec.current = r
    r.start()
    setMic('recording')
    setNote(timings ? 'Listening. Stop when you’re done. Your pace and pauses are noted; the sound itself is not kept.' : 'Listening. Stop when you’re done.')
  }
  const load = async () => {
    localStorage.setItem(KEY, '1')
    setMic('loading')
    try {
      await ask({ type: 'load' }, (p) => p.total && setNote(`Getting the speech model: ${(p.loaded / 1e6).toFixed(0)} of ${(p.total / 1e6).toFixed(0)} MB (${p.file?.split('/').pop() ?? ''})`))
      await record()
    } catch (err) {
      setMic('idle')
      setNote(`The speech model didn’t load: ${err.message}. You can still type.`)
    }
  }
  const onMic = () => {
    if (mic === 'recording') return rec.current?.stop()
    if (mic !== 'idle') return
    let ok = false
    try {
      ok = localStorage.getItem(KEY) === '1'
    } catch {}
    ok ? load() : setMic('asking')
  }
  useEffect(() => () => rec.current?.state === 'recording' && rec.current.stop(), [])

  return (
    <div className="attach">
      <input ref={file} type="file" accept="image/*" hidden onChange={(e) => (take(e.target.files?.[0]), (e.target.value = ''))} />
      <div className="attach-buttons">
        <button type="button" className="icon-btn" aria-haspopup="menu" aria-expanded={menu} disabled={disabled} onClick={() => setMenu(!menu)} aria-label="Add a photo" title="Add a photo">
          <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="2.5" y="5" width="15" height="11" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" /><circle cx="10" cy="10.5" r="3" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M7 5 l1-1.5 h4 l1 1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
        </button>
        <button type="button" className={`icon-btn${mic === 'recording' ? ' live' : ''}`} disabled={disabled || mic === 'loading' || mic === 'working'} onClick={onMic} aria-pressed={mic === 'recording'} aria-label={mic === 'recording' ? 'Stop recording' : 'Speak your answer'} title={mic === 'recording' ? 'Stop' : 'Speak your answer'}>
          {mic === 'recording' ? <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="5.5" y="5.5" width="9" height="9" rx="1.5" fill="currentColor" /></svg> : <svg viewBox="0 0 20 20" aria-hidden="true"><rect x="7.5" y="2.5" width="5" height="9" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M4.5 9.5 a5.5 5.5 0 0 0 11 0 M10 15 v2.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>}
        </button>
      </div>
      {menu && (
        <div className="attach-menu" role="menu">
          <button type="button" role="menuitem" onClick={() => (setMenu(false), file.current?.click())}>Upload a photo</button>
          <button type="button" role="menuitem" onClick={() => (setMenu(false), setCam(true))}>Use the camera</button>
          <p className="fine">Or paste a picture into the box.</p>
        </div>
      )}
      {mic === 'asking' && (
        <div className="attach-ask" role="dialog" aria-label="Turn on speech">
          <p><strong>Speak your answers?</strong> Your computer turns speech into text itself, so the sound never leaves it and isn’t kept. That needs a one-time download of {MODEL_SIZE}: a small speech model from Hugging Face and the engine that runs it from jsDelivr.</p>
          <div className="row">
            <button type="button" className="primary" onClick={load}>Download and turn on</button>
            <button type="button" className="quiet" onClick={() => setMic('idle')}>Not now</button>
          </div>
        </div>
      )}
      {photo && (
        <div className="attach-photo">
          <img src={photo} alt="The photo you’re about to send" />
          <button type="button" className="linkish" onClick={() => setPhoto(null)}>Remove</button>
        </div>
      )}
      {note && <p className="attach-note" role="status">{note}</p>}
      {cam && <Camera onShot={(url) => (setPhoto(url), setCam(false))} onClose={() => setCam(false)} />}
    </div>
  )
}

// A small camera window: live view, one button to take the picture.
function Camera({ onShot, onClose }) {
  const video = useRef(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    let stream
    navigator.mediaDevices?.getUserMedia({ video: true }).then(
      (s) => {
        stream = s
        if (video.current) video.current.srcObject = s
      },
      () => setErr('The camera is blocked. Allow it for this page in your browser, or upload a photo instead.'),
    )
    const esc = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', esc)
    return () => (stream?.getTracks().forEach((t) => t.stop()), window.removeEventListener('keydown', esc))
  }, [])
  return (
    <div className="modal-back" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal camera" role="dialog" aria-modal="true" aria-label="Take a photo">
        {err ? <p role="alert">{err}</p> : <video ref={video} autoPlay playsInline muted />}
        <div className="row">
          {!err && <button type="button" className="primary" autoFocus onClick={async () => onShot(await shrink(video.current))}>Take the photo</button>}
          <button type="button" className="quiet" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  )
}
