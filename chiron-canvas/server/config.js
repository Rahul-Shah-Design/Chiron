import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
export const ROOT = root
// Two versions of the app can run side by side, to compare them:
//   stream: slides and conversation in one stream (port 4747, data/)
//   slides: one slide at a time, with the conversation on the slide (port 4748, data-slides/)
// Each has its own port and its own saved data, so neither touches the other.
export const LAYOUT = process.env.CHIRON_LAYOUT === 'slides' ? 'slides' : 'stream'
// How Claude Code runs. background: the app server starts it hidden and feeds it events (the default).
// terminal: the old way, a Claude Code session in a terminal window that listens on a channel.
export const CLAUDE = process.env.CHIRON_CLAUDE === 'terminal' ? 'terminal' : 'background'
export const DEFAULT_PORT = LAYOUT === 'slides' ? 4748 : 4747
export const DATA = process.env.CHIRON_DATA ? path.resolve(process.env.CHIRON_DATA) : path.join(root, LAYOUT === 'slides' ? 'data-slides' : 'data')
// The launcher writes the port it ended up on into the data folder (the usual one may be taken on
// this computer), so the channel server and `npm run stop` find the app without being told.
const savedPort = () => {
  try {
    return Number(fs.readFileSync(path.join(DATA, '.port'), 'utf8')) || 0
  } catch {
    return 0
  }
}
export const PORT = Number(process.env.CHIRON_PORT) || savedPort() || DEFAULT_PORT
export const URL_ = `http://localhost:${PORT}`
