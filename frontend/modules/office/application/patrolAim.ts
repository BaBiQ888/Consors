import * as T from 'three'

function mesh(node: T.Object3D): node is T.Mesh {
  return 'isMesh' in node && node.isMesh === true
}

export type PatrolTarget = { owner: string; kind: 'person' | 'screen' }
type Entity = { kind: string; id: string }

// Both pointer and reticle use the nearest visible surface. Do not search
// past a wall, desktop, chair or another employee for a more useful hit.
export function patrolHit(
  ray: T.Raycaster, scene: T.Scene, entities: ReadonlyMap<T.Object3D, Entity>,
  seated: (key: string) => string | undefined,
): PatrolTarget | undefined {
  const surfaces: T.Object3D[] = []
  scene.traverseVisible(node => {
    if (!mesh(node)) return
    const mat = node.material
    if (Array.isArray(mat) || (mat.visible && (!mat.transparent || mat.opacity >= 0.16))) surfaces.push(node)
  })
  const hit = ray.intersectObjects(surfaces, false)[0]
  if (!hit || hit.distance > 4.8) return
  let screen = false
  for (let part: T.Object3D | null = hit.object; part; part = part.parent) {
    screen ||= part.name === 'display' || part.name === 'desk-screen' || part.name === 'desk-sign'
    const entity = entities.get(part)
    if (entity?.kind === 'staff') return { kind: 'person', owner: entity.id }
    if (entity?.kind === 'item' && screen) {
      const owner = seated(entity.id)
      if (owner) return { kind: 'screen', owner }
    }
  }
}

// Turn the entire seated figure with the chair, then use the neck for
// the remaining angle. A short glance never swivels completely backwards.
export function greeting(relative: number, full: boolean, previous = 0) {
  let angle = Math.atan2(Math.sin(relative), Math.cos(relative))
  if (Math.abs(angle) > 2.95 && previous * angle < 0) angle = Math.sign(previous) * Math.abs(angle)
  const swivel = T.MathUtils.clamp(angle * (full ? 0.75 : 0.31), -2.36, 2.36)
  return { swivel, neck: T.MathUtils.clamp(angle - swivel, -0.89, 0.89) }
}
