// Every interactive Chiron can put on a page. Add one here and in catalog.json.
// Each gets the same props: { id, modes, link, pointer }
//   modes:   control name -> 'open' | 'locked' | 'hidden'
//   link:    register({ moveControl }), report(state), event({ kind, ... })
//   pointer: { part, label } when Chiron is pointing at one of its parts
import IcelandRift from './IcelandRift.jsx'

export const interactives = { 'iceland-rift': IcelandRift }
