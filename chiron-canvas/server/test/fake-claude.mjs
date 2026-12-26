#!/usr/bin/env node
// A stand-in for `claude -p --input-format stream-json --output-format stream-json`, for tests.
// It speaks the same line protocol on stdin and stdout, starts the canvas MCP server the way
// Claude Code would, and answers each event with one tool call. It is not a model.
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import readline from 'node:readline'
import { fileURLToPath } from 'node:url'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'

const DATA = process.env.CHIRON_DATA
const args = process.argv.slice(2)
const record = (file, line) => fs.appendFileSync(path.join(DATA, file), line + '\n')
const flag = (name) => fs.existsSync(path.join(DATA, name))

if (args[0] === 'auth') {
  console.log(JSON.stringify({ loggedIn: !flag('fake-signed-out') }))
  process.exit(0)
}
record('fake-argv.log', args.join(' '))
if (process.env.ANTHROPIC_API_KEY) record('fake-argv.log', 'GOT AN API KEY')
const resume = args.includes('--resume') ? args[args.indexOf('--resume') + 1] : null
if (resume && flag('fake-cannot-resume')) {
  console.error(`No conversation found with session ID: ${resume}`)
  process.exit(1)
}
const session = resume ?? crypto.randomUUID()
const out = (m) => process.stdout.write(JSON.stringify({ ...m, session_id: session }) + '\n')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const client = new Client({ name: 'fake-claude', version: '0' }, { capabilities: {} })
await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.join(root, 'server', 'channel.js')], env: process.env, stderr: 'ignore' }))
const call = async (name, a) => JSON.parse((await client.callTool({ name, arguments: a })).content[0].text)

let started = false
let freshSession = false
let chain = Promise.resolve()
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  chain = chain.then(() => turn(JSON.parse(line))).catch((e) => record('fake-received.log', `ERROR ${e.message}`))
}).on('close', () => chain.then(() => client.close()).then(() => process.exit(0)))

async function turn(msg) {
  // A message with a photo arrives as a list: the event's text, then the picture itself.
  const parts = Array.isArray(msg.message.content) ? msg.message.content : null
  const text = parts ? parts.find((x) => x.type === 'text').text : msg.message.content
  if (parts) record('fake-images.log', parts.filter((x) => x.type === 'image').map((x) => `${x.source.media_type} ${x.source.data.length}`).join(','))
  record('fake-received.log', text)
  if (!started) {
    started = true
    out({ type: 'system', subtype: 'init', claude_code_version: 'fake', skills: flag('fake-no-skill') ? [] : ['chiron-canvas'], agents: ['slide-builder'], mcp_servers: [{ name: 'canvas', status: 'connected' }] })
  }
  const [, kind, course] = text.match(/^<channel source="canvas" kind="([^"]*)" course="([^"]*)"/) ?? []
  const body = JSON.parse(text.split('\n')[1])
  const said = body.text ?? ''
  // Opening a course page needs no reply (real Chiron says nothing either). Remember a new session for the next reply.
  if (kind === 'course_opened') {
    freshSession ||= !!body.new_session
    return out({ type: 'result', subtype: 'success', is_error: false, permission_denials: [], queued_turn_count: 0 })
  }
  if (freshSession) (body.new_session = true), (freshSession = false)
  const end = (extra = {}) => out({ type: 'result', subtype: 'success', is_error: false, permission_denials: [], queued_turn_count: 0, ...extra })
  if (said.includes('LIMIT')) {
    out({ type: 'assistant', error: 'rate_limit', message: { content: [{ type: 'text', text: 'You have hit your limit.' }] } })
    return end({ is_error: true, result: 'You have hit your limit.' })
  }
  if (said.includes('DIE') && !flag('fake-ok')) process.exit(1) // stops before replying, every time
  const already = String(body.resent_after_restart ?? '').includes('ALREADY')
  if (!already) {
    if (kind === 'answer_submitted' || body.open_question) await call('respond', { course, slide: body.slide ?? body.open_question.slide, text: `reply to: ${said || 'your answer'}`, verdict: 'right', expects_answer: false, making_next: false })
    else await call('say', { course, text: `reply to: ${said}${body.new_session ? ' [new session]' : ''}`, expects_answer: false })
  } else if (said.includes('TWICE')) {
    // A misbehaving model that replies again anyway: the app must refuse it.
    record('fake-received.log', `DUPLICATE REFUSED: ${JSON.stringify(await call('respond', { course, slide: body.slide ?? body.open_question?.slide, text: 'a second reply', verdict: 'right' }))}`)
  }
  if (said.includes('CRASH') && !body.resent_after_restart) process.exit(1) // stops after replying, before the turn ends
  end(said.includes('DENY') ? { permission_denials: [{ tool_name: 'Bash', tool_input: { command: 'ls' } }] } : {})
}
