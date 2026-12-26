// A stand-in for Claude Code, for tests: starts the channel server the way Claude Code does,
// prints every channel event it receives, and calls tools on request (one JSON per line on stdin).
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import readline from 'node:readline'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const client = new Client({ name: 'stand-in-tutor', version: '0' })
client.fallbackNotificationHandler = async (n) => {
  if (n.method === 'notifications/claude/channel') console.log(JSON.stringify({ event: { ...n.params.meta, body: JSON.parse(n.params.content) } }))
}
await client.connect(new StdioClientTransport({ command: process.execPath, args: ['server/channel.js'], cwd: root, env: process.env, stderr: 'inherit' }))
console.log(JSON.stringify({ ready: true, tools: (await client.listTools()).tools.map((t) => t.name) }))
for await (const line of readline.createInterface({ input: process.stdin })) {
  const { name, args } = JSON.parse(line)
  const r = await client.callTool({ name, arguments: args ?? {} })
  console.log(JSON.stringify({ result: JSON.parse(r.content[0].text) }))
}
