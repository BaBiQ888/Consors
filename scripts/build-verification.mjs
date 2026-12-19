import { buildBundles } from './build-meta.mjs'

await buildBundles({ verification: true })
console.log('Built portable acceptance checks')
