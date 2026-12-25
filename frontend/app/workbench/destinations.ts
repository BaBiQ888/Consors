import { researchRoute } from '../../contracts/navigation'

// A route's primary daily access path. Advanced mode keeps the original module,
// including features of a module not exposed to employees as tools.
const groups = {
  work: [42, 72, 76],
  connection: [33],
  assistant: [13, 14, 15, 16, 17, 19, 35, 37, 45, 49, 55, 58, 69, 71],
  service: [12, 38, 39, 43, 44, 47, 48, 50, 51, 53, 54, 60, 68, 70],
  advanced: [
    18, 20, 21, 22, 23, 24, 25, 26, 27, 30, 34, 36, 40, 41, 46, 52, 56, 57, 59,
    61, 62, 63, 64, 65, 66, 67, researchRoute,
  ],
}
export function moduleDestinations(entries: readonly { id: number }[]) {
  const routes = new Map<number, string>()
  for (const [path, ids] of Object.entries(groups)) {
    for (const id of ids) {
      if (routes.has(id)) throw Error('业务入口归属重复 · ' + id)
      routes.set(id, path)
    }
  }
  if (entries.length !== routes.size || new Set(entries.map(m => m.id)).size !== routes.size ||
      entries.some(m => !routes.has(m.id)))
    throw Error('请核对业务入口与经营模块清单。')
  return routes
}
