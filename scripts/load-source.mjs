import { build } from 'esbuild'
export async function load(path) {
  const response = await build({
    entryPoints: [path],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: 'node22',
  })
  return import(
    'data:text/javascript;base64,' + Buffer.from(response.outputFiles[0].contents).toString('base64')
  )
}
