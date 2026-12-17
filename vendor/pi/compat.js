// No implicit providers or credentials in the standalone release.
export { EventStream } from './event-stream.js'
export { validateToolArguments } from './validation.js'
export function streamSimple() {
  throw new Error('Consors requires a task-scoped transport')
}
