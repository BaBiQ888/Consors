import { backendTypes } from './backend-types.mjs'
import { buildBundles } from './build-meta.mjs'

await backendTypes({ check: false })
await buildBundles()
console.log('Built portable service modules')
