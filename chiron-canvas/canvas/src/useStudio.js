// The page's end of the link to the app server.
import { useEffect, useRef, useState, useCallback } from 'react'

const PORT = import.meta.env.DEV ? 4747 : location.port
const WS_URL = `ws://${location.hostname}:${PORT}/ws`

export function useStudio({ onFly, onGoto }) {
  const [state, setState] = useState(null)
  const [connected, setConnected] = useState(false)
  const ws = useRef(null)
  const interactives = useRef(new Map()) // "course/slide" -> { moveControl }
  const openCourse = useRef(null)
  const handlers = useRef({ onFly, onGoto })
  handlers.current = { onFly, onGoto }

  const send = useCallback((msg) => {
    if (msg.type === 'open') openCourse.current = msg.course
    if (ws.current?.readyState === 1) ws.current.send(JSON.stringify(msg))
  }, [])

  useEffect(() => {
    let stopped = false
    let retry
    function connect() {
      const sock = new WebSocket(WS_URL)
      ws.current = sock
      sock.onopen = () => {
        setConnected(true)
        if (openCourse.current) sock.send(JSON.stringify({ type: 'open', course: openCourse.current }))
      }
      sock.onclose = () => {
        setConnected(false)
        clearTimeout(retry)
        if (!stopped) retry = setTimeout(connect, 1000)
      }
      sock.onmessage = (e) => {
        const msg = JSON.parse(e.data)
        if (msg.type === 'state') setState(msg)
        else if (msg.type === 'fly') handlers.current.onFly?.(msg)
        else if (msg.type === 'goto') handlers.current.onGoto?.(msg)
        else if (msg.type === 'review_note') window.dispatchEvent(new CustomEvent('chiron-review-note', { detail: msg }))
        else if (msg.type === 'cmd') {
          const target = interactives.current.get(`${msg.course}/${msg.slide}`)
          const reply = { type: 'ack', id: msg.id, course: msg.course, slide: msg.slide }
          if (!target) sock.send(JSON.stringify({ ...reply, ok: false, error: 'That slide is not on screen.' }))
          else sock.send(JSON.stringify({ ...reply, ok: true, state: target.moveControl(msg.control, msg.value) }))
        }
      }
    }
    connect()
    // Closing the tab on purpose tells the app, so it can stop. Sleep, a sleeping tab or a dropped
    // network never say this, and the app stays up for them.
    const bye = (e) => !e.persisted && ws.current?.readyState === 1 && ws.current.send(JSON.stringify({ type: 'bye' }))
    // Back from sleep or back to this tab: reconnect at once instead of waiting for the next try.
    const wake = () => {
      if (stopped || document.visibilityState !== 'visible') return
      if (!ws.current || ws.current.readyState > 1) (clearTimeout(retry), connect())
    }
    window.addEventListener('pagehide', bye)
    window.addEventListener('online', wake)
    window.addEventListener('pageshow', wake)
    document.addEventListener('visibilitychange', wake)
    return () => {
      stopped = true
      clearTimeout(retry)
      window.removeEventListener('pagehide', bye)
      window.removeEventListener('online', wake)
      window.removeEventListener('pageshow', wake)
      document.removeEventListener('visibilitychange', wake)
      ws.current?.close()
    }
  }, [])

  // What every interactive gets, so a new one needs no special rules.
  const linkFor = useCallback(
    (course, slide) => ({
      register(h) {
        interactives.current.set(`${course}/${slide}`, h)
        return () => interactives.current.delete(`${course}/${slide}`)
      },
      report: (s) => send({ type: 'sim_state', course, slide, state: s }),
      event: (event) => send({ type: 'sim_event', course, slide, event }),
    }),
    [send],
  )

  return { state, connected, send, linkFor }
}
