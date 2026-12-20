import { involved } from '../../../../shared/domain/office/people'
import type { Company } from '../../../../shared/domain/office/model'
import { reserved } from '../../../../shared/domain/collaboration/project'
import * as T from 'three'

export const periods = { auto: '跟随时间', day: '白天', sunset: '黄昏', night: '夜晚' } as const
export type Mode = keyof typeof periods
export type Period = Exclude<Mode, 'auto'>
export function periodAt(mode: Mode, hour: number): Period {
  if (mode !== 'auto') return mode
  return hour >= 19 || hour < 6 ? 'night' : hour >= 17 ? 'sunset' : 'day'
}
export const lightKey = 'consors:lighting:v1'
export function loadLight(): Mode {
  try {
    const value = localStorage.getItem(lightKey)
    if (value && Object.hasOwn(periods, value)) return value as Mode
  } catch {}
  return 'auto'
}

export type Signal = {
  action: 'budget' | 'task' | 'project' | 'files'
  label: string
  target: string
  review: boolean
}
export function deskSignal(c: Company, id: string): Signal | undefined {
  const job = c.duty?.ledger?.jobs.find(
    (r) => r.owner === id && r.status === 'budget' && c.duty?.pending.some((x) => x.id === r.id),
  )
  if (job) return { action: 'budget', target: job.target, label: '等待额度', review: false }
  const tasks = c.tasks.filter(
    (t) => t.work && (t.work.delegation ? t.owner === id : involved(t, id)),
  )
  const projects = c.projects || []
  const missing = tasks.find((t) => t.state === 'blocked' || t.state === 'failed')
  if (missing)
    return {
      action: 'task',
      target: missing.id,
      label:
        missing.work?.step === '待补资料'
          ? '待补资料'
          : missing.state === 'failed'
            ? '执行失败'
            : '待授权',
      review: false,
    }
  const failed = projects.find(
    (p) =>
      (p.stage === 'failed' &&
        (p.tasks?.editor.output ? p.members.designer.id : p.members.editor.id) === id) ||
      (p.review?.pending?.error && p.members.editor.id === id),
  )
  if (failed)
    return {
      action: failed.review ? 'files' : 'project',
      target: failed.id,
      label: '等待处理',
      review: false,
    }
  if (tasks.some((t) => t.state === 'doing' || t.state === 'paused') || reserved(c, id)) return
  const review = tasks.find((t) => t.state === 'review')
  if (review) return { action: 'task', target: review.id, label: '待验收', review: true }
  const team = projects.find(
    (p) => p.stage === 'review' && !p.review?.pending && p.members.editor.id === id,
  )
  if (team) return { action: 'files', target: team.id, label: '待验收', review: true }
}

// Each point corresponds to a luminaire in the cutaway, in world space.
const lamps = [
  [-4.13, 2.61, -3.8, 7.5, 4.6],
  [-5.97, 1.85, -0.92, 6, 4.7],
  [1.54, 2.63, -4.12, 7, 5.8],
  [-1.1, 3.7, 1.75, 19, 6.4],
  [3.7, 3.25, 0.44, 12, 6.2],
  [10.36, 3.09, -2.87, 13, 5.2],
  [10.25, 2.48, 0.63, 8, 5.55],
  [-3.5, 3.65, 8.9, 18, 4.85],
  [3.5, 3.65, 8.9, 18, 4.85],
] as const
export function illumination(period: Period) {
  const group = new T.Group()
  const night = period === 'night',
    sunset = period === 'sunset'
  group.add(
    new T.HemisphereLight(
      night ? 0xa3c5ff : sunset ? 0xffebdf : 0xfff9ed,
      night ? 0xd0a2af : 0xffdeb3,
      night ? 0.91 : sunset ? 1.46 : 1.84,
    ),
  )
  const key = new T.DirectionalLight(
    night ? 0x97b7ff : sunset ? 0xffb269 : 0xfff3dc,
    night ? 0.91 : sunset ? 2.13 : 1.88,
  )
  key.position.set(sunset ? -10 : -4.7, sunset ? 6 : 11, 5.4)
  key.castShadow = true
  Object.assign(key.shadow.camera, { left: -16, right: 16, bottom: -16, top: 16, near: 0.1, far: 38 })
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.mapSize.set(2048, 2048)
  key.shadow.bias = -0.00022
  key.shadow.normalBias = 0.018
  key.shadow.radius = 3
  group.add(key)
  const fill = new T.DirectionalLight(night ? 0x9fa9ff : 0xe2f3ff, night ? 0.46 : sunset ? 0.68 : 0.79)
  fill.position.set(6, 5, 3)
  group.add(fill)
  if (period !== 'day')
    for (const [x, y, z, power, radius] of lamps) {
      const light = new T.PointLight(0xffc277, power * (night ? 1 : 0.42), radius, 1.75)
      light.position.set(x, y, z)
      group.add(light)
    }
  return group
}
// Cheaper falloff for the software rasterizer. Static objects cache this per
// vertex so animated poses and window lights work without WebGL.
export function warmLight(x: number, y: number, z: number) {
  let light = 0
  for (const [a, b, c, power, radius] of lamps) {
    const d = (x - a) ** 2 + (y - b) ** 2 + (z - c) ** 2
    if (d < radius * radius) light += (power * (1 - d / (radius * radius)) ** 2) / (d + 1.25)
  }
  return Math.min(1.35, light * 0.54)
}
