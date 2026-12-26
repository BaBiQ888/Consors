import * as T from 'three'
import { groundTheme, themes } from '../../../../shared/domain/office/expansion'
import { yaw } from '../../../../shared/domain/office/layout'
import type { Company } from '../../../../shared/domain/office/model'
import { architecture, free, furnishing, person } from './art'
import { annexInterior, floorScene } from './floorScene'
import type { Studio } from './showroom/geometry'
import { furniture } from './showroom/world'
import type { SeatChoices } from './seats'
import type { Period } from './studio'

// The two background layers are stills. Share the active renderer and immutable
// studio meshes, then immediately release the temporary scene and its geometry.
export function drawNeighbor(
  source: HTMLCanvasElement,
  target: HTMLCanvasElement,
  render: (scene: T.Scene) => void,
  company: Company,
  level: number,
  period: Period,
  choices: SeatChoices,
  studio?: Studio,
  shell?: T.Group,
) {
  const ctx = target.getContext('2d')
  if (!ctx?.drawImage) return
  const c = floorScene(company, level)
  const f = company.m21?.floors[level - 2]
  const theme = f ? themes[f.theme] : groundTheme(c)
  const scene = new T.Scene()
  scene.userData.period = period
  const light = new T.DirectionalLight(0xffeddb, 2.2)
  light.position.set(-7, 12, 4)
  scene.add(light, new T.HemisphereLight(0xfffdf8, 0xffe1cd, 1.9))
  const ground = !f ? shell?.clone() : undefined
  if (ground) ground.visible = true
  scene.add(f ? annexInterior(f, studio) : ground ?? architecture(period, theme, c.layout))
  try {
    studio?.decorate(theme)
    for (const item of c.items) {
      const fixture = studio ? furniture(studio, item) : furnishing(item)
      fixture.position.set(item.x, 0, item.z)
      fixture.rotation.y = yaw(item)
      scene.add(fixture)
    }
    const { occupants } = choices.plan(c, level)
    for (const employee of c.staff) {
      const p = occupants.get(employee.id)
      if (!p) continue
      const actor = person(employee.look, employee.appearance)
      actor.root.position.set(p.x, p.lift, p.z)
      actor.root.rotation.y = p.face
      actor.pose(0, false, true, false)
      scene.add(actor.root)
    }
    render(scene)
    const scale = Math.min(1, 760 / Math.max(source.width, source.height))
    target.width = Math.max(1, Math.round(source.width * scale))
    target.height = Math.max(1, Math.round(source.height * scale))
    ctx.drawImage(source, 0, 0, target.width, target.height)
  } finally {
    ground?.removeFromParent()
    free(scene)
  }
}
