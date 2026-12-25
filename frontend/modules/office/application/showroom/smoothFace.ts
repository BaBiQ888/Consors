import * as T from 'three'

// The original spheres have only twelve segments around each eye. Split each
// edge once on a cubic Hermite curve using the authored tangent planes. This
// runs on shared templates at load time, never while dragging a slider.
export function smoothFace(g: T.BufferGeometry) {
  const pos = g.getAttribute('position'),
    normal = g.getAttribute('normal'),
    color = g.getAttribute('color')
  const positions = Array.from(pos.array),
    normals = Array.from(normal.array),
    colors = Array.from(color.array)
  const edges = new Map<number, number>(),
    indices: number[] = []
  const a = new T.Vector3(),
    b = new T.Vector3(),
    na = new T.Vector3(),
    nb = new T.Vector3(),
    delta = new T.Vector3()
  function midpoint(i: number, j: number) {
    const key = Math.min(i, j) * pos.count + Math.max(i, j)
    const found = edges.get(key)
    if (found !== undefined) return found
    a.fromBufferAttribute(pos, i)
    b.fromBufferAttribute(pos, j)
    na.fromBufferAttribute(normal, i)
    nb.fromBufferAttribute(normal, j)
    delta.subVectors(b, a)
    a.lerp(b, 0.5)
      .addScaledVector(na, -0.125 * na.dot(delta))
      .addScaledVector(nb, 0.125 * nb.dot(delta))
    na.add(nb).normalize()
    const index = positions.length / 3
    positions.push(a.x, a.y, a.z)
    normals.push(na.x, na.y, na.z)
    for (let c = 0; c < 3; c++) colors.push((color.array[i * 3 + c] + color.array[j * 3 + c]) * 0.5)
    edges.set(key, index)
    return index
  }
  const faces = g.getIndex()!
  for (let k = 0; k < faces.count; k += 3) {
    const x = faces.getX(k),
      y = faces.getX(k + 1),
      z = faces.getX(k + 2)
    const xy = midpoint(x, y),
      yz = midpoint(y, z),
      zx = midpoint(z, x)
    indices.push(x, xy, zx, xy, y, yz, zx, yz, z, xy, yz, zx)
  }
  g.setIndex(indices)
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3))
  g.setAttribute('normal', new T.Float32BufferAttribute(normals, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
}
