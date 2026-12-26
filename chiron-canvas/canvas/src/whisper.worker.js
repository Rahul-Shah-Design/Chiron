// Speech to text, on this computer. The audio arrives here as numbers, is turned into words by a
// small Whisper model, and is dropped. Nothing is sent anywhere: the only network use is the
// one-time download of the model itself.
// transformers.js is loaded from jsDelivr the first time the mic is used, at a pinned version, so
// that installing Chiron stays small (bundling it pulls in about 500 MB of packages that only its
// Node side needs). It is part of the one-time download the learner agrees to.
const LIB = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2'
let lib = null

// One model for both uses, so there is one download. The "_timestamped" build can also say when
// each word was spoken, which speaking practice needs.
export const MODEL = 'onnx-community/whisper-tiny.en_timestamped'
let asr = null

self.onmessage = async (e) => {
  const { id, type, audio, words } = e.data
  try {
    if (!asr) {
      lib ??= await import(/* @vite-ignore */ LIB)
      asr = await lib.pipeline('automatic-speech-recognition', MODEL, {
        dtype: 'q8',
        progress_callback: (p) => p.status === 'progress' && self.postMessage({ id, type: 'progress', file: p.file, loaded: p.loaded, total: p.total }),
      })
    }
    if (type === 'load') return self.postMessage({ id, type: 'ready' })
    const out = await asr(audio, { chunk_length_s: 30, return_timestamps: words ? 'word' : false })
    self.postMessage({
      id,
      type: 'text',
      text: String(out.text ?? '').trim(),
      words: words ? (out.chunks ?? []).map((c) => ({ text: c.text, start: c.timestamp?.[0], end: c.timestamp?.[1] })) : null,
    })
  } catch (err) {
    self.postMessage({ id, type: 'error', message: String(err?.message ?? err).slice(0, 300) })
  }
}
