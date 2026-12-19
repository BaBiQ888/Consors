import { readFile } from 'node:fs/promises'
const coreLicenses = await Promise.all(
  ['fflate'].map((n) => readFile('node_modules/' + n + '/LICENSE', 'utf8')),
)
export async function uiLicenses() {
  const licenses = await Promise.all(
    ['react', 'react-dom', 'scheduler', 'lucide-react', 'three', 'fflate'].map(
      async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8')),
    ),
  )
  licenses.push(...piLicenses)
  return licenses
}
const piLicenses = [
  await readFile('vendor/pi/LICENSE', 'utf8'),
  await readFile('node_modules/typebox/license', 'utf8'),
]

import { build } from 'esbuild'
// Production bundles must depend only on shared logic and packaged libraries.
export async function bundleNode(input, outfile, { verification = false, piOnly = false } = {}) {
  const licenses = verification ? await uiLicenses() : [...coreLicenses, ...piLicenses]
  const built = await build({
    entryPoints: [input],
    outfile,
    platform: 'node',
    format: 'esm',
    bundle: true,
    minify: true,
    target: 'node22',
    legalComments: 'inline',
    metafile: true,
    banner: { js: '/*\n' + (piOnly ? licenses.slice(-2) : licenses).join('\n') + '\n*/' },
    plugins: verification
      ? []
      : [
          {
            name: 'reject-client-imports',
            setup(build) {
              build.onLoad({ filter: /[\\/]frontend[\\/]/ }, () => ({
                errors: [{ text: '生产服务不能引入浏览器实现' }],
              }))
            },
          },
        ],
  })
  return Object.keys(built.metafile.inputs)
}
