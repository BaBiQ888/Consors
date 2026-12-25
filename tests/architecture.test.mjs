import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { inspect, impact, graph } from '../scripts/architecture.mjs'
import { api, localPaths, stationPaths } from '../shared/dist/contracts/api.js'
import { config, httpListener, createHandler } from '../backend/dist/http/gateway.js'

test('架构 · 静态、动态、类型和转出路径都不能越层引用', () => {
  for (const [file, example] of [
    ['sdk/a.mjs', "import '../shared/dist/contracts/api.js'"],
    ['examples/a.mjs', "import '../backend/dist/start.js'"],
    ['frontend/a.ts', "import { start } from '../backend/dist/start.js'"],
    ['frontend/a.ts', "const run = () => import('../backend/dist/start.js')"],
    [
      'frontend/a.ts',
      "import type { Receipt } from '../backend/dist/modules/workforce/application/duty.js'",
    ],
    ['backend/src/a.ts', "export * from '../../frontend/app/main.tsx'"],
    ['shared/a.ts', "const data = require('../frontend/modules/employees/application/pi.ts')"],
    ['shared/a.ts', "type Job = import('../frontend/modules/platform/application/duty').Job"],
  ])
    assert.throws(() => inspect(file, example), /跨层引用/)
  assert.throws(
    () => inspect('shared/domain/employees/a.ts', "import {Agent} from '../../../vendor/pi/agent.js'"),
    /框架依赖/,
  )
  assert.doesNotThrow(() => inspect('shared/adapters/a.ts', "import '../../vendor/pi/agent.js'"))
  assert.throws(() => inspect('shared/a.ts', "import {createElement} from 'react'"), /界面库/)
  assert.throws(
    () => inspect('frontend/a.ts', "import { readFile } from 'fs/promises'"),
    /Node 模块/,
  )
  assert.throws(() => inspect('shared/a.ts', "localStorage.getItem('test')"), /浏览器存档/)
  assert.throws(() => inspect('shared/a.ts', "fetch('example')"), /网络请求/)
  assert.throws(() => inspect('frontend/a.ts', "fetch('/api/duty')"), /接口常量/)
  assert.throws(() => inspect('sdk/app.mjs', "fetch('/api/duty')"), /开放工作接口/)
  assert.deepEqual([...inspect('sdk/app.mjs', "fetch('/api/v2/work')").used], ['openApps'])
  assert.doesNotThrow(() =>
    inspect(
      'frontend/infrastructure/transport/http.ts',
      "import { api } from '../../../shared/dist/contracts/api.js';fetch(api.duty)",
    ),
  )
})
test('架构 · 模块索引涵盖全部验收项，更改共享代码可定位设计与测试', () => {
  const catalog = JSON.parse(readFileSync('specs/catalog.json', 'utf8'))
  const entries = Object.entries(catalog.modules)
  assert.ok(entries.length >= 111)
  for (let n = 101; n <= 110; n++) {
    const start = 177 + 2 * (n - 101)
    assert.deepEqual(catalog.modules['M' + n].criteria, ['A' + start, 'A' + (start + 1)])
  }
  assert.deepEqual(catalog.modules['M79.5'].criteria, ['A113', 'A114', 'A115'])
  assert.deepEqual(catalog.modules.M75.criteria, ['A98', 'A99', 'A100'])
  assert.deepEqual(catalog.modules.M76.criteria, ['A101', 'A102', 'A103'])
  assert.deepEqual(catalog.modules.M80.criteria, ['A116', 'A117', 'A118'])
  assert.deepEqual(catalog.modules.M81.criteria, ['A119', 'A120', 'A121'])
  assert.deepEqual(catalog.modules.M85.criteria, ['A131', 'A132', 'A133'])
  assert.deepEqual(catalog.modules.M84.criteria, ['A128', 'A129', 'A130'])
  assert.deepEqual(catalog.modules.M83.criteria, ['A125', 'A126', 'A127'])
  assert.deepEqual(catalog.modules.M82.criteria, ['A122', 'A123', 'A124'])
  assert.deepEqual(catalog.modules.M79.criteria, ['A110', 'A111', 'A112'])
  assert.deepEqual(catalog.modules.M78.criteria, ['A107', 'A108', 'A109'])
  assert.deepEqual(catalog.modules.M77.criteria, ['A104', 'A105', 'A106'])
  assert.deepEqual(catalog.modules.M74.criteria, ['A95', 'A96', 'A97'])
  assert.deepEqual(catalog.modules.M73.criteria, ['A92', 'A93', 'A94'])
  assert.equal(
    new Set(entries.flatMap(([, m]) => m.criteria)).size,
    Object.keys(catalog.evidence).length,
  )
  for (const [id, m] of entries) {
    assert.ok(m.tests.length > 0 && m.files.length > 0, id)
    for (const a of m.criteria) assert.equal(catalog.evidence[a].id, id)
  }
  const scan = graph()
  const assistant = impact('shared/contracts/company-assistant.ts', scan, catalog)
  assert.ok(assistant.direct.includes('M101'))
  assert.ok(assistant.tests.includes('tests/company-assistant.test.mjs'))
  assert.deepEqual(catalog.modules.M100.criteria, ['A174', 'A175', 'A176'])
  assert.deepEqual(catalog.modules.M99.criteria, ['A171', 'A172', 'A173'])
  assert.deepEqual(catalog.modules.M98.criteria, ['A168', 'A169', 'A170'])
  assert.deepEqual(catalog.modules.M97.criteria, ['A165', 'A166', 'A167'])
  assert.deepEqual(catalog.modules.M96.criteria, ['A162', 'A163', 'A164'])
  assert.deepEqual(catalog.modules.M95.criteria, ['A159', 'A160', 'A161'])
  assert.deepEqual(catalog.modules.M94.criteria, ['A156', 'A157', 'A158'])
  assert.deepEqual(catalog.modules.M93.criteria, ['A153', 'A154', 'A155'])
  assert.deepEqual(catalog.modules.M92.criteria, ['A151', 'A152'])
  assert.deepEqual(catalog.modules.M91.criteria, ['A149', 'A150'])
  assert.deepEqual(catalog.modules.M90.criteria, ['A146', 'A147', 'A148'])
  assert.deepEqual(catalog.modules.M89.criteria, ['A143', 'A144', 'A145'])
  assert.deepEqual(catalog.modules.M88.criteria, ['A140', 'A141', 'A142'])
  assert.deepEqual(catalog.modules.M87.criteria, ['A137', 'A138', 'A139'])
  assert.deepEqual(catalog.modules.M86.criteria, ['A134', 'A135', 'A136'])
  assert.ok(scan.reverse.get('sdk/consors.mjs').has('examples/open-work.mjs'))
  assert.ok(impact('sdk/consors.mjs', scan, catalog).direct.includes('M86'))
  const runtime = impact('backend/dist/modules/runtime/kernel.js', scan, catalog)
  assert.deepEqual(runtime, impact('backend/src/modules/runtime/kernel.ts', scan, catalog))
  assert.deepEqual(runtime, impact('backend/modules/runtime/kernel.mjs', scan, catalog))
  assert.ok(scan.paths.every((file) => !file.includes('/dist/')))
  assert.ok(runtime.direct.includes('M80'))
  assert.ok(runtime.tests.includes('tests/runtime-parity.test.mjs'))
  const entry = impact('frontend/modules/employees/views/EntryWork.tsx', scan, catalog)
  assert.ok(entry.direct.includes('M81'))
  assert.ok(entry.tests.includes('tests/entry-runtime.test.mjs'))
  const invites = impact('backend/dist/modules/employees/application/invitations.js', scan, catalog)
  assert.ok(invites.direct.includes('M82'))
  assert.ok(invites.tests.includes('tests/invitation-runtime.test.mjs'))
  const tools = impact('backend/dist/modules/employees/application/tool-directory.js', scan, catalog)
  assert.ok(tools.direct.includes('M83'))
  assert.ok(tools.tests.includes('tests/tool-runtime.test.mjs'))
  const wake = impact('backend/dist/modules/employees/application/wake-queue.js', scan, catalog)
  assert.ok(wake.direct.includes('M84'))
  assert.ok(wake.tests.includes('tests/wake-replay.test.mjs'))
  const payload = impact('backend/dist/modules/employees/adapters/work-payloads.js', scan, catalog)
  assert.ok(payload.direct.includes('M85'))
  assert.ok(payload.tests.includes('tests/work-payloads.test.mjs'))
  const storage = impact('backend/dist/infrastructure/storage/postgres.js', scan, catalog)
  assert.ok(storage.direct.includes('M79.5'))
  assert.ok(storage.tests.includes('tests/postgres.test.mjs'))
  const r = impact('shared/domain/platform/persistentWorkspace-store.ts', scan, catalog)
  assert.ok(r.direct.includes('M50'))
  assert.ok(r.tests.includes('tests/m50.test.mjs'))
  assert.throws(() => impact('shared/non-existent-file.ts', scan, catalog), /找不到/)
})
async function listen(t, cloudOnly, basic = false) {
  const settings = config({}, true)
  const server = createServer().listen(0, '127.0.0.1')
  await once(server, 'listening')
  settings.origin = 'http://127.0.0.1:' + server.address().port
  settings.cloudOnly = cloudOnly
  const fake = {
    request: () => {
      throw Error('未授权时不得进入业务层')
    },
  }
  const handler = createHandler(
    settings,
    '<head></head>',
    undefined,
    cloudOnly || basic ? undefined : fake,
    fake,
    cloudOnly || basic ? undefined : fake,
  )
  server.on('request', httpListener(handler, settings))
  t.after(() => {
    server.close()
    server.closeAllConnections()
  })
  return (path) =>
    fetch(settings.origin + path, {
      method: 'POST',
      headers: { origin: settings.origin, 'Content-Type': 'application/json' },
      body: '{}',
    })
}
test('架构 · 实际 HTTP 监听覆盖页面接口，独立站拒绝本机工作与不明路径', async (t) => {
  const office = await listen(t, false),
    station = await listen(t, true),
    basic = await listen(t, false, true)
  assert.equal(localPaths.length, Object.keys(api).length + 1)
  assert.deepEqual([...stationPaths].sort(), ['/', api.cloud, api.worker, api.webhook].sort())
  for (const path of Object.values(api)) {
    if ([api.worker, api.webhook].includes(path)) continue
    assert.equal((await office(path)).status, [api.generate, api.openWork, api.openApps, api.modelConnections].includes(path) ? 404 : 403, path)
    if (path === api.generate || path === api.duty) {
      assert.equal((await basic(path)).status, path === api.generate ? 403 : 404, path)
    }
    assert.equal((await station(path)).status, path === api.cloud ? 403 : 404, path)
  }
  assert.equal((await office('/api/unknown')).status, 404)
  assert.equal((await station('/api/unknown')).status, 404)
})
