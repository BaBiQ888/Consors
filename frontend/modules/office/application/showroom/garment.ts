import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Appearance } from '../../../../../shared/domain/office/appearance'

// The compact Blender torso has its shoulders at the cheeks. Re-cut each
// layer for the longer spine, using the same vertex colour and light model.
export function garment(a: Appearance) {
  const pieces: T.BufferGeometry[] = []
  const top = new T.Color(a.topColor)
  const shadow = top.clone().multiplyScalar(0.68)
  const warm = new T.Color('#fff5df')
  function add(g: T.BufferGeometry, tone: T.Color) {
    const pos = g.attributes.position
    const colors = new T.BufferAttribute(new Float32Array(pos.count * 3), 3)
    for (let i = 0; i < pos.count; i++) {
      const occlusion = 0.94 - 0.15 * Math.exp(-(((pos.getY(i) - 1.28) / 0.044) ** 2))
      colors.setXYZ(i, tone.r * occlusion, tone.g * occlusion, tone.b * occlusion)
    }
    g.setAttribute('color', colors)
    g.deleteAttribute('uv')
    pieces.push(g)
  }
  function fabric(rows: number[][], tone: T.Color, folds = 0) {
    const g = new T.LatheGeometry(
      rows.map(([y, x]) => new T.Vector2(x, y)),
      56,
    )
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const [y, x, z] = rows[i % rows.length]
      const grain = folds * 0.003 * Math.sin(11 * Math.atan2(p.getZ(i), p.getX(i)) + y * 5)
      p.setZ(i, (p.getZ(i) * z) / Math.max(0.001, x) + grain)
    }
    g.computeVertexNormals()
    add(g, tone)
  }
  function seam(points: number[][], r: number, tone: T.Color) {
    const path = new T.CatmullRomCurve3(points.map(([x, y, z]) => new T.Vector3(x, y, z)))
    add(new T.TubeGeometry(path, 16, r, 7), tone)
  }
  function patch(points: number[][], tone: T.Color) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points.flat(), 3))
    g.setIndex([0, 1, 2, 0, 2, 3])
    g.computeVertexNormals()
    add(g, tone)
  }
  const jacket = a.top === 'jacket',
    sweater = a.top === 'knit',
    hood = a.top === 'hoodie'
  const hem = jacket ? 0.584 : 0.626
  const broad = hood ? 0.018 : 0
  fabric(
    [
      [hem, 0, 0],
      [hem, 0.249, 0.185],
      [hem + 0.014, 0.255, 0.19],
      [0.708, 0.252, 0.189],
      [0.78, 0.231 + broad, 0.165 + broad],
      [0.862, 0.217 + broad, 0.148 + broad],
      [0.94, 0.218 + broad, 0.152 + broad],
      [1.034, 0.245, 0.171],
      [1.094, 0.254, 0.18],
      [1.161, 0.259, 0.166],
      [1.216, 0.267, 0.144],
      [1.24, 0.258, 0.135],
      [1.261, 0.218, 0.126],
      [1.29, 0.101, 0.092],
      [1.286, 0, 0],
    ],
    top,
    1,
  )
  fabric(
    [
      [1.249, 0.096, 0.088],
      [1.345, 0.073, 0.073],
      [1.41, 0.073, 0.076],
      [1.506, 0.094, 0.091],
      [1.512, 0, 0],
    ],
    new T.Color(a.skin),
  )
  if (sweater || hood) {
    fabric(
      [
        [hem - 0.006, 0.25, 0.188],
        [hem, 0.258, 0.193],
        [hem + 0.047, 0.257, 0.194],
        [hem + 0.054, 0.248, 0.183],
      ],
      top.clone().multiplyScalar(0.83),
    )
    fabric(
      [
        [1.257, 0.14, 0.115],
        [1.29, 0.134, 0.114],
        [1.32, 0.109, 0.095],
        [1.315, 0.075, 0.071],
      ],
      sweater ? warm : top,
    )
  }
  if (hood) {
    add(new T.SphereGeometry(1, 28, 14).scale(0.212, 0.136, 0.157).translate(0, 1.214, -0.111), top)
    for (const s of [-1, 1]) {
      seam(
        [
          [s * 0.052, 1.296, 0.103],
          [s * 0.062, 1.201, 0.16],
          [s * 0.058, 1.1, 0.195],
          [s * 0.056, 1.039 + 0.029 * s, 0.184],
        ],
        0.006,
        warm,
      )
      seam(
        [
          [s * 0.163, 0.803, 0.134],
          [s * 0.115, 0.881, 0.154],
          [s * 0.098, 0.908, 0.152],
          [0, 0.91, 0.175],
        ],
        0.007,
        shadow,
      )
    }
  } else {
    if (jacket) {
      patch(
        [
          [-0.095, 1.285, 0.14],
          [-0.084, 1.195, 0.177],
          [0.084, 1.195, 0.177],
          [0.095, 1.285, 0.14],
        ],
        warm,
      )
      patch(
        [
          [-0.084, 1.195, 0.177],
          [-0.071, 1.085, 0.19],
          [0.071, 1.085, 0.19],
          [0.084, 1.195, 0.177],
        ],
        warm,
      )
      patch(
        [
          [-0.071, 1.085, 0.19],
          [0, 0.886, 0.178],
          [0.003, 0.886, 0.178],
          [0.071, 1.085, 0.19],
        ],
        warm,
      )
    }
    for (const s of [-1, 1]) {
      if (jacket)
        patch(
          [
            [s * 0.082, 1.291, 0.13],
            [s * 0.182, 1.188, 0.142],
            [s * 0.13, 1.123, 0.193],
            [0, 0.863, 0.175],
          ],
          shadow,
        )
      if (!sweater)
        patch(
          [
            [s * 0.078, 1.322, 0.043],
            [s * 0.125, 1.258, 0.145],
            [s * 0.076, 1.184, 0.181],
            [0, 1.269, 0.139],
          ],
          warm,
        )
    }
    if (!sweater)
      seam(
        [
          [0, 0.724, 0.19],
          [0, 0.891, 0.154],
          [0, 1.091, 0.181],
          [0, 1.24, 0.14],
        ],
        0.005,
        jacket ? warm : shadow,
      )
    for (const [y, z] of [
      [1.17, 0.167],
      [1.063, 0.18],
      [0.959, 0.16],
      [0.851, 0.154],
      [0.737, 0.186],
    ]) {
      if (jacket && y > 0.9) continue
      add(
        new T.SphereGeometry(0.015, 12, 8).translate(0, y, z),
        sweater ? new T.Color('#976943') : jacket ? new T.Color('#cfad76') : warm,
      )
    }
  }
  return mergeGeometries(pieces)
}
