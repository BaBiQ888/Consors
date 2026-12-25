import { Group } from 'three'
import { fixtures, angle, type Amenity, type Fixture } from '../../../../shared/domain/office/floor'

// Keep the coordinates of the authored mesh behind one pivot. The same
// transform drives both renderers and the live preview during a drag.
export function pivot(parent: Group, f: Fixture, contents: Group) {
  const base = fixtures[f]
  const root = new Group()
  root.name = '@' + f
  root.position.set(base.x, 0, base.z)
  contents.position.set(-base.x, 0, -base.z)
  root.add(contents)
  parent.add(root)
  return root
}
export function position(root: Group, a: Amenity, lift = 0) {
  root.position.set(a.x, lift, a.z)
  root.rotation.y = angle(a)
}
