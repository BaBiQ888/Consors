// Read-only developer example. Supply a machine credential out of band.
// Never send the token, work result or employee messages to an observer.
import { createConsorsV2 } from '../sdk/consors.mjs'

export async function inspectApp(options, id, signal) {
  const app = createConsorsV2(options)
  const { operations } = await app.capabilities({}, { signal })
  const result = { operations }
  if (operations.includes('status')) {
    for await (const state of app.subscribe({ id }, { signal, maxPolls: 1 })) {
      result.phase = state.phase
      result.revision = state.revision
    }
  }
  if (operations.includes('audit')) result.events = (await app.audit({ signal })).entries
  return result
}
