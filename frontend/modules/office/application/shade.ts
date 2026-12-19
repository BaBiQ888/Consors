import * as T from 'three'

// Soft contact at the base of furniture even when the key light is behind it.
const size = 64,
  data = new Uint8Array(size * size * 4)
for (let row = 0; row < size; row++) {
  for (let col = 0; col < size; col++) {
    const x = (2 * (col + 0.5)) / size - 1,
      y = (2 * (row + 0.5)) / size - 1
    const a = Math.max(0, 1 - x * x - y * y)
    data.set([255, 255, 255, Math.round(a * a * 255)], (row * size + col) * 4)
  }
}
const texture = new T.DataTexture(data, size, size)
texture.magFilter = T.LinearFilter
texture.needsUpdate = true
const material = new T.MeshBasicMaterial({
  map: texture,
  color: '#6a3f26',
  transparent: true,
  depthWrite: false,
  opacity: 0.29,
})
const geometry = new T.PlaneGeometry(1, 1)
export function shade(parent: T.Object3D, x: number, z: number, w: number, d: number, y = 0.017) {
  const plane = new T.Mesh(geometry, material)
  plane.position.set(x, y, z)
  plane.rotation.x = -Math.PI / 2
  plane.scale.set(w, d, 1)
  plane.userData.shade = true
  plane.raycast = () => {}
  parent.add(plane)
}
export function freeShadows() {
  texture.dispose()
  material.dispose()
  geometry.dispose()
}
