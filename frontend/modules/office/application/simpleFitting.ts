import { sanitary } from './wing'
import type { Group } from 'three'
import { catalogue, type Kind } from '../../../../shared/domain/office/fittings'
import { box, cyl, chair, leaves, mug, white, dark, wood, oak, clay } from '../../../demos/fixtures'
import { bookcase, loungeSeat } from './layoutArt'

// Low polygon equivalents for browsers without WebGL2, in the same pivots.
export function simpleFitting(g: Group, k: Kind) {
  const [, w, d] = catalogue[k]
  switch (k) {
    case 'screen':
    case 'vanity':
    case 'wc':
      sanitary(g, k)
      break
    case 'chair':
    case 'swivel':
      chair(g, 0, 0, 0, '#d97c51')
      break
    case 'square':
    case 'conference':
    case 'executive':
      box(g, '#f7ce92', 0, 0.97, 0, w, 0.16, d, 0.06)
      for (const x of [-w * 0.31, w * 0.31]) {
        box(g, wood, x, 0.46, 0, 0.13, 0.92, d * 0.73)
        box(g, white, x, 1.06, 0, 0.42, 0.014, 0.6)
      }
      mug(g, 0, 1.055, 0.15, clay)
      break
    case 'sofa':
      loungeSeat(g)
      g.scale.set(1.48, 1, 1.24)
      break
    case 'side':
      cyl(g, white, 0, 0.82, 0, 0.6, 0.09)
      cyl(g, wood, 0, 0.39, 0, 0.12, 0.78)
      break
    case 'plant':
    case 'fern':
    case 'palm':
      leaves(g, 0, 0, 0, w * 1.64, clay)
      break
    case 'library':
    case 'shelf':
    case 'books':
      bookcase(g)
      g.scale.set(w / 1.54, k === 'library' ? 2.2 : 1.4, 1)
      break
    case 'art':
    case 'board':
    case 'print':
      box(g, wood, 0, 2.2, 0, w, 1.38, 0.09)
      box(g, k === 'board' ? white : '#84ad94', 0, 2.2, 0.05, w - 0.1, 1.27, 0.02)
      break
    case 'pendant':
    case 'lamp': {
      const y = k === 'lamp' ? 1.87 : 2.8
      cyl(g, dark, 0, k === 'lamp' ? 0.9 : 3.41, 0, 0.024, k === 'lamp' ? 1.8 : 1.15)
      cyl(g, clay, 0, y, 0, 0.23, 0.36, 0.32)
      break
    }
    case 'rack':
      box(g, oak, 0, 2.45, 0, w, 0.09, d)
      for (const x of [-1, -0.5, 0, 0.5, 1]) cyl(g, clay, x, 2.68, 0, 0.13, 0.36)
      break
    case 'fridge':
      box(g, '#e8e5d9', 0, 1.22, 0, w, 2.44, d, 0.095)
      box(g, dark, -0.39, 0.99, 0.56, 0.06, 0.44, 0.067)
      break
    case 'coffee':
    case 'sink':
    case 'prep':
      box(g, '#65937c', 0, 0.5, 0, w, 0.96, 0.94, 0.03)
      box(g, oak, 0, 1.02, 0, w, 0.1, d, 0.03)
      box(g, '#e8be85', 0, 0.79, 0.49, 0.28, 0.047, 0.04)
      if (k === 'sink') {
        box(g, dark, 0, 1.08, 0, 0.88, 0.05, 0.46)
        cyl(g, white, 0, 1.3, -0.32, 0.03, 0.53)
        box(g, white, 0, 1.55, -0.16, 0.057, 0.06, 0.34)
      } else if (k === 'coffee') {
        box(g, white, 0, 1.49, -0.04, 0.97, 0.84, 0.6, 0.07)
        box(g, dark, 0, 1.35, 0.27, 0.86, 0.54, 0.16)
        mug(g, 0, 1.1, 0.41, clay)
      } else leaves(g, 0, 1.065, 0, 0.49)
  }
}
