// Build an unlabelled evaluation packet. Never include the expected tool, the
// argument fixture, prior operation order or file of origin beside a request.
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { isEntry } from '../scripts/is-entry.mjs'
import { load } from './load.mjs'

const { businessCatalog } = await load('frontend/modules/employees/application/business/index.ts')
export function inventory() {
  return businessCatalog().flatMap(({module,name})=>businessCatalog(module).actions.map(spec=>({
    module, name, ...spec,
  })))
}
export function requests(files = readdirSync('tests').filter(f=>/^goals-[\w-]+\.test\.mjs$/.test(f))) {
  return files.flatMap(file => {
    const text = readFileSync('tests/'+file,'utf8')
    return Array.from(text.matchAll(/\bask\(\s*(-?\d+)\s*,\s*'([\w]+)'\s*,\s*'([^'\n]+)'/g),
      ([,module,action,goal])=>({file,module,action,goal}))
  })
}
export function packet(cases) {
  const hash = s => createHash('sha256').update(s).digest('hex')
  const goals = [...new Set(cases.map(r => r.goal))].sort((a,b)=>hash(a).localeCompare(hash(b)))
  return { catalog:inventory(), goals }
}
if (isEntry(import.meta.url)) {
  const files = process.argv.slice(2)
  if (files.some(f=>!/^goals-[\w-]+\.test\.mjs$/.test(f))) throw Error('请指定对话测试文件名。')
  process.stdout.write(JSON.stringify(packet(requests(files.length?files:undefined)))+'\n')
}
