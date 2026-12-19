import { type Seed } from '../../modules/platform/application/workspace'

export type Resume = { id: number; seed: Seed }
export type Selection = { id: number; seed?: Seed; key: number }
export function panelFamily(id: number) {
  if (id >= 63 && id <= 67) return 'delivery'
  if (id >= 68 && id <= 72) return 'employees'
  return 'regular'
}
export function routeChange(from: number, to: number, withMaterial: boolean) {
  if (from === to && !withMaterial) return 'stay'
  if (!withMaterial && panelFamily(from) === 'employees' && panelFamily(to) === 'employees')
    return 'tab'
  return 'leave'
}

export function handoff(from: number, id: number, seed: Seed, needsLogin: boolean) {
  const { name, text, goal, workspaceRef, parentRun, reference, authorId } = seed
  if (!text.trim()) throw Error('请先选择有内容的资料')
  if (needsLogin && ((from === 39 && (id === 40 || id === 41)) || (from === 58 && id === 60))) {
    return { id: 22, resume: { id, seed: { name, text, goal, parentRun } } }
  }
  // The reference and author are review inputs. Never copy them by default.
  const review = id === 51 || id === 52 || id === 57 ? { reference, authorId } : {}
  return { id, seed: { name, text, goal, workspaceRef, parentRun, ...review } }
}

export function selectModule(
  current: Selection,
  id: number,
  seed: Seed | undefined,
  resume: Resume | undefined,
  authenticated: boolean,
) {
  if (id === 60 && !seed && resume?.id === 60 && authenticated) seed = resume.seed
  if (id === 59 && current.id === 60 && current.seed && authenticated)
    resume = { id: 60, seed: current.seed }
  else if (id !== 22 && !(id === 59 && resume?.id === 60)) resume = undefined
  return { selected: { id, seed, key: current.key + 1 }, resume }
}
