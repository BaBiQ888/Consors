import { createHash } from 'node:crypto'

// Identities that employees, duty and schedules persist independently. They must
// produce the same bytes everywhere, so they are computed in one place.
const sha256 = (text: string) => createHash('sha256').update(text).digest('hex')

// One browser client and one company form a workspace. Sessions, ledgers,
// grants and desktop backups are keyed by this value.
export const workspaceKey = (client: string, company: string) => sha256(client + '|' + company)

export interface PinnedRoute {
  endpoint: string
  model: string
  key?: string
  prices: unknown
  protocol?: string
}
// A grant stays bound to the provider, remote model, credentials and price it
// was approved with. Changing any of them for this route requires a new grant.
export const routePin = (route: PinnedRoute) =>
  sha256(JSON.stringify([route.endpoint, route.model, route.key, route.prices, ...(route.protocol ? [route.protocol] : [])]))
