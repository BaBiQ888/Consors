import { warmLight } from '../../office/application/studio'
import * as T from 'three'

// Orthographic fallback for devices without WebGL. Rasterize the same baked
// meshes and depth-test each pixel so picking and layout share the 3D scene.
export function software(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  const cache = new WeakMap<T.Mesh, { matrix: T.Matrix4; values: Float32Array }>()
  const world = new T.Vector3()
  let w = 0,
    h = 0,
    image: ImageData,
    pixels: Uint32Array,
    zbuf: Float32Array
  const gamma = Int32Array.from({ length: 1024 }, (_, i) =>
    Math.min(255, Math.round(255 * Math.pow(i / 512, 0.46))),
  )
  function pixel(r: number, g: number, b: number) {
    return (
      0xff000000 |
      gamma[Math.min(1023, Math.floor(r))] |
      (gamma[Math.min(1023, Math.floor(g))] << 8) |
      (gamma[Math.min(1023, Math.floor(b))] << 16)
    )
  }
  return {
    setSize(width: number, height: number) {
      canvas.width = w = Math.max(1, Math.round(width))
      canvas.height = h = Math.max(1, Math.round(height))
      image = ctx.createImageData(w, h)
      pixels = new Uint32Array(image.data.buffer)
      zbuf = new Float32Array(w * h)
    },
    render(scene: T.Scene, camera: T.Camera) {
      zbuf.fill(Infinity)
      pixels.fill(0)
      scene.updateMatrixWorld()
      camera.updateMatrixWorld()
      const vp = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      const matrix = new T.Matrix4(),
        norm = new T.Matrix3()
      const a = new T.Vector3(),
        b = a.clone(),
        c = a.clone(),
        n = a.clone()
      scene.traverseVisible((o) => {
        if (!(o instanceof T.Mesh) || !o.userData.baked) return
        const { position, normal, color } = o.geometry.attributes
        matrix.multiplyMatrices(vp, o.matrixWorld)
        norm.getNormalMatrix(o.matrixWorld)
        const night = scene.userData.period === 'night',
          sunset = scene.userData.period === 'sunset'
        const lit = o.userData.lit
        let warmth = cache.get(o)
        if (!lit && (night || sunset) && (!warmth || !warmth.matrix.equals(o.matrixWorld))) {
          const values = warmth?.values || new Float32Array(position.count)
          for (let j = 0; j < position.count; j++) {
            world.fromBufferAttribute(position, j).applyMatrix4(o.matrixWorld)
            values[j] = warmLight(world.x, world.y, world.z)
          }
          warmth = { matrix: o.matrixWorld.clone(), values }
          cache.set(o, warmth)
        }
        for (let j = 0; j < position.count; j += 3) {
          a.fromBufferAttribute(position, j).applyMatrix4(matrix)
          b.fromBufferAttribute(position, j + 1).applyMatrix4(matrix)
          c.fromBufferAttribute(position, j + 2).applyMatrix4(matrix)
          const ax = ((a.x + 1) * w) / 2,
            ay = ((1 - a.y) * h) / 2,
            bx = ((b.x + 1) * w) / 2,
            by = ((1 - b.y) * h) / 2,
            cx = ((c.x + 1) * w) / 2,
            cy = ((1 - c.y) * h) / 2
          const det = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy)
          if (det >= -1e-5) continue
          const minX = Math.max(0, Math.floor(Math.min(ax, bx, cx))),
            maxX = Math.min(w - 1, Math.ceil(Math.max(ax, bx, cx)))
          const minY = Math.max(0, Math.floor(Math.min(ay, by, cy))),
            maxY = Math.min(h - 1, Math.ceil(Math.max(ay, by, cy)))
          if (minX > maxX || minY > maxY) continue
          n.fromBufferAttribute(normal, j).applyNormalMatrix(norm)
          const light =
            512 * (0.635 + 0.18 * n.y + Math.max(0.36 * n.x + 0.84 * n.y + 0.32 * n.z, 0) * 0.39)
          // Interpolate lamp intensity with the barycentric weights already
          // used for depth. Large panels no longer show a diagonal lighting seam.
          const values = warmth?.values
          const heat = values?.[j + 2] ?? 0
          const du = values ? values[j] - heat : 0
          const dv = values ? values[j + 1] - heat : 0
          const r = color.getX(j) * (lit ? 512 : light)
          const g = color.getY(j) * (lit ? 512 : light)
          const bl = color.getZ(j) * (lit ? 512 : light)
          const rgb = values ? 0 : pixel(r, g, bl)
          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              const u = ((by - cy) * (x + 0.5 - cx) + (cx - bx) * (y + 0.5 - cy)) / det
              const v = ((cy - ay) * (x + 0.5 - cx) + (ax - cx) * (y + 0.5 - cy)) / det
              if (u < 0 || v < 0 || u + v > 1) continue
              const d = c.z + u * (a.z - c.z) + v * (b.z - c.z),
                idx = y * w + x
              if (d < zbuf[idx]) {
                if (values) {
                  const glow = heat + du * u + dv * v
                  pixels[idx] = night
                    ? pixel(r * (0.234 + glow), g * (0.301 + glow * 0.571), bl * (0.599 + glow * 0.178))
                    : pixel(
                        r * (0.91 + glow * 0.36),
                        g * (0.63 + glow * 0.36),
                        bl * (0.48 + glow * 0.29),
                      )
                } else pixels[idx] = rgb
                zbuf[idx] = d
              }
            }
          }
        }
      })
      // Blobs and the drag highlight are depth-tested against the rendered floor.
      scene.traverseVisible((o) => {
        if (!(o instanceof T.Mesh) || (!o.userData.shade && !o.userData.marker)) return
        matrix.multiplyMatrices(vp, o.matrixWorld)
        a.set(0, 0, 0).applyMatrix4(matrix)
        b.set(0.5, 0, 0).applyMatrix4(matrix).sub(a)
        c.set(0, o.userData.shade ? 0.5 : 0, o.userData.marker ? 0.5 : 0)
          .applyMatrix4(matrix)
          .sub(a)
        const mx = ((a.x + 1) * w) / 2,
          my = ((1 - a.y) * h) / 2,
          bx = (b.x * w) / 2,
          by = (-b.y * h) / 2,
          cx = (c.x * w) / 2,
          cy = (-c.y * h) / 2
        const dw = Math.abs(bx) + Math.abs(cx),
          dh = Math.abs(by) + Math.abs(cy),
          det = bx * cy - cx * by
        if (!det) return
        const rgb = o.material.color.getHex()
        for (let y = Math.max(0, Math.floor(my - dh)); y < Math.min(h, my + dh); y++)
          for (let x = Math.max(0, Math.floor(mx - dw)); x < Math.min(w, mx + dw); x++) {
            const u = ((x + 0.5 - mx) * cy - (y + 0.5 - my) * cx) / det,
              v = ((y + 0.5 - my) * bx - (x + 0.5 - mx) * by) / det
            const dist = 1 - u * u - v * v,
              idx = y * w + x
            if (Math.abs(u) > 1 || Math.abs(v) > 1 || (!o.userData.marker && dist < 0)) continue
            if (!Number.isFinite(zbuf[idx]) || a.z + b.z * u + c.z * v > zbuf[idx] + 0.00015) continue
            const opacity = o.userData.marker ? 0.57 : dist * dist * 0.33
            const color = pixels[idx]
            const red = (color & 255) * (1 - opacity) + (rgb >> 16) * opacity
            const green = ((color >> 8) & 255) * (1 - opacity) + ((rgb >> 8) & 255) * opacity
            const blue = ((color >> 16) & 255) * (1 - opacity) + (rgb & 255) * opacity
            pixels[idx] = 0xff000000 | red | (green << 8) | (blue << 16)
          }
      })
      ctx.putImageData(image, 0, 0)
    },
    dispose() {},
  }
}
