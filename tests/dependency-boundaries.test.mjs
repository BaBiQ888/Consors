import { test } from 'node:test'
import assert from 'node:assert/strict'
import { inspect, assertAcyclic } from '../scripts/architecture.mjs'
test('业务层 · 拦截反向引用、直连页面、冒用回调和运行时环路', () => {
  for (const [file, target, problem] of [
    [
      'frontend/modules/tools/application/query.ts',
      'frontend/modules/tools/views/Panel.tsx',
      /视图/,
    ],
    ['frontend/modules/tools/views/Panel.tsx', 'frontend/app/main.tsx', /应用外壳/],
    [
      'frontend/infrastructure/transport/clients.ts',
      'frontend/modules/office/application/store.ts',
      /传输层/,
    ],
    ['frontend/modules/tools/views/Panel.tsx', 'shared/contracts/api.ts', /传输层/],
    ['backend/src/modules/employees/application/calls.ts', 'backend/src/http/gateway.ts', /HTTP/],
    [
      'backend/src/modules/organization/domain/a.ts',
      'backend/src/modules/organization/persistence/ledger.ts',
      /端口/,
    ],
    [
      'backend/src/modules/organization/persistence/a.ts',
      'backend/src/modules/organization/application/billing.ts',
      /持久化层/,
    ],
    ['shared/domain/office/scene.ts', 'shared/application/duty.ts', /业务规则/],
    ['shared/contracts/api.ts', 'shared/domain/projects/task.ts', /契约层/],
  ]) {
    assert.throws(() => inspect(file, "import './bad'", () => target), problem)
  }
  assert.throws(
    () => inspect('frontend/modules/tools/views/Panel.tsx', 'fetch(requestUrl)'),
    /传输层/,
  )
  assert.throws(
    () =>
      inspect('frontend/modules/tools/views/Panel.tsx', "const headers={'X-Consors': 'secret'}"),
    /凭据/,
  )
  assert.throws(
    () => inspect('backend/src/modules/employees/domain/policy.ts', "import 'node:sqlite'"),
    /基础设施/,
  )
  assert.throws(
    () =>
      assertAcyclic(
        new Map([
          ['a', ['b']],
          ['b', ['c']],
          ['c', ['b']],
        ]),
      ),
    /b → c → b/,
  )
  assert.doesNotThrow(() =>
    assertAcyclic(
      new Map([
        ['a', ['b', 'c']],
        ['b', ['c']],
      ]),
    ),
  )
})
