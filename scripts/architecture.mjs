// Walk static imports, re-exports, literal dynamic imports and Node requires.
// Include type-only edges in the impact analysis so data model changes are visible.
import { readFileSync, existsSync, readdirSync, realpathSync } from 'node:fs'
import { dirname, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isBuiltin } from 'node:module'
import ts from 'typescript'
import { isEntry } from './is-entry.mjs'
import { load } from './load-source.mjs'

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)))
const local = (path) => relative(root, path).split(sep).join('/')
const read = (path) => readFileSync(resolve(root, path), 'utf8')
const areas = ['frontend', 'shared', 'backend', 'sdk', 'examples']
const registry = await load(resolve(root, 'shared/contracts/api.ts'))
export const { api } = registry
const { localPaths, stationPaths } = registry
const routes = new Set(Object.values(api))
const station = new Set(stationPaths)
function files(dir) {
  return readdirSync(resolve(root, dir), { withFileTypes: true }).flatMap((ent) => {
    const path = dir + '/' + ent.name
    if (ent.isSymbolicLink()) throw Error('运行目录不接受链接 ' + path)
    if (ent.isDirectory())
      return ['backend/dist', 'shared/dist'].includes(path) || ent.name === 'node_modules'
        ? []
        : files(path)
    return /\.(?:tsx?|mjs|js)$/.test(path) ? [path] : []
  })
}
// Resolve runtime paths back to the files reviewed and indexed in source control.
function sourcePath(file) {
  return file
    .replace(/^backend\/dist\/(.+)\.js$/, 'backend/src/$1.ts')
    .replace(/^shared\/dist\/contracts\/(.+)\.js$/, 'shared/contracts/$1.ts')
    .replace(/^backend\/src\/generated\/([^/]+)\.(?:js|ts)$/, 'backend/src/generated/$1.d.ts')
}
function target(file, request) {
  const raw = resolve(root, sourcePath(local(resolve(root, dirname(file), request))))
  const path = [raw, raw + '.ts', raw + '.tsx', raw + '.mjs', raw + '.js'].find((p) =>
    existsSync(p),
  )
  if (!path) throw Error(file + ' 找不到 ' + request)
  return sourcePath(local(realpathSync(path)))
}
export function inspect(file, source, resolvePath = target) {
  const tier = file.split('/')[0]
  const refs = new Set(),
    used = new Set()
  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  function error(node, msg) {
    const n = tree.getLineAndCharacterOfPosition(node.getStart(tree)).line + 1
    throw Error(file + ' 第 ' + n + ' 行 ' + msg)
  }
  if (tree.parseDiagnostics.length) throw Error(file + ' 存在语法错误')
  const runtime = new Set()
  const browser =
    tier === 'frontend' && !file.startsWith('frontend/host/') && file !== 'frontend/start.mjs'
  const transport = file === 'frontend/infrastructure/transport/http.ts'
  const policy = tier === 'backend' && file.includes('/domain/')
  const typedBackend = tier === 'backend' && file.endsWith('.ts')
  const core = typedBackend && (policy || file.includes('/application/') || file.includes('/modules/runtime/'))
  function dependency(node, onlyType = false) {
    if (!node || !ts.isStringLiteralLike(node)) return
    const spec = node.text
    if (!spec.startsWith('.')) {
      if (spec.startsWith('/') || spec.startsWith('file:')) error(node, '禁止跨层引用绝对路径')
      if (['sdk', 'examples'].includes(tier) && !isBuiltin(spec))
        error(node, '独立客户端只能引用 Node 内置模块和 SDK')
      if (core && !isBuiltin(spec)) error(node, '外部包应由后端适配器隔离')
      if (core && /^(?:node:)?(?:sqlite|fs|http|https|net|child_process)(?:\/|$)/.test(spec))
        error(node, '业务规则和用例不能直接访问基础设施')
      if (policy && isBuiltin(spec) && !['node:crypto', 'crypto'].includes(spec))
        error(node, '领域规则不得访问基础设施')
      if (
        tier === 'frontend' &&
        file.includes('/application/') &&
        /^(react|react-dom|lucide-react)(\/|$)/.test(spec)
      )
        error(node, '应用逻辑不能依赖视图')

      if ((tier === 'shared' || browser) && (isBuiltin(spec) || spec.startsWith('node:')))
        error(node, '禁止引用 Node 模块 ' + spec)
      if (tier !== 'frontend' && /^(react|react-dom|lucide-react|three)(\/|$)/.test(spec))
        error(node, '禁止引用界面库 ' + spec)
      return
    }
    const dest = resolvePath(file, spec)
    const targetTier = dest.split('/')[0]
    if (['sdk', 'examples'].includes(tier) && targetTier !== 'sdk')
      error(node, '独立客户端不能跨层引用 ' + dest)
    if (targetTier === 'vendor' && /\/(domain|application|contracts)\//.test(file))
      error(node, '框架依赖应由适配器隔离 ' + dest)
    if (
      ![tier, 'shared', 'vendor'].includes(targetTier) &&
      !(tier === 'examples' && targetTier === 'sdk') &&
      !(file === 'backend/src/bootstrap/handler.ts' && dest === 'scripts/check-market.mjs')
    )
      error(node, '不允许跨层引用 ' + dest)
    if (browser) {
      if (dest.startsWith('frontend/host/') || dest === 'frontend/start.mjs')
        error(node, '页面不能引用宿主')
      if (!transport && dest === 'shared/contracts/api.ts')
        error(node, '接口常量仅供 HTTP 传输层使用')
      if (
        file.startsWith('frontend/infrastructure/') &&
        targetTier === 'frontend' &&
        !dest.startsWith('frontend/infrastructure/')
      )
        error(node, '传输层不能引用业务模块 ' + dest)
      if (file.includes('/application/') && /\/(views|workbench)\//.test(dest))
        error(node, '应用逻辑不能依赖视图 ' + dest)
      if (file.startsWith('frontend/modules/') && dest.startsWith('frontend/app/'))
        error(node, '业务模块不能依赖应用外壳 ' + dest)
    }
    if (tier === 'backend') {
      if (core && /\/(?:adapters|persistence|infrastructure|providers|bootstrap)\//.test(dest))
        error(node, '业务规则和用例应通过端口注入适配器 ' + dest)
      if (
        !file.startsWith('backend/src/http/') &&
        !file.startsWith('backend/src/bootstrap/') &&
        file !== 'backend/src/start.ts' &&
        dest.startsWith('backend/src/http/')
      )
        error(node, '业务层不能反向导入 HTTP 网关')
      if (policy && !dest.includes('/domain/') && targetTier !== 'shared')
        error(node, '领域规则不能访问适配器或用例 ' + dest)
      if (file.includes('/persistence/') && dest.includes('/application/'))
        error(node, '持久化层不能依赖应用层')
    }
    if (!onlyType) {
      if (file.startsWith('shared/domain/') && dest.startsWith('shared/application/'))
        error(node, '业务规则不能反向执行应用用例')
      if (
        file.startsWith('shared/contracts/') &&
        dest.startsWith('shared/') &&
        !dest.startsWith('shared/contracts/')
      )
        error(node, '契约层不能执行业务规则')
      runtime.add(dest)
    }
    refs.add(dest)
  }
  function visit(node) {
    if (typedBackend && node.kind === ts.SyntaxKind.AnyKeyword)
      error(node, '后端业务类型不能使用 any')
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      dependency(
        node.moduleSpecifier,
        node.isTypeOnly ||
          node.importClause?.isTypeOnly ||
          (node.importClause?.namedBindings?.elements?.length &&
            !node.importClause.name &&
            node.importClause.namedBindings.elements.every((e) => e.isTypeOnly)),
      )
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument))
      dependency(node.argument.literal, true)
    if (
      browser &&
      !transport &&
      ts.isStringLiteralLike(node) &&
      node.text.toLowerCase() === 'x-consors'
    )
      error(node, '页面凭据必须经传输层使用')
    if (ts.isCallExpression(node)) {
      const expr = node.expression
      if (
        browser &&
        !transport &&
        ((ts.isIdentifier(expr) && expr.text === 'fetch') ||
          (ts.isPropertyAccessExpression(expr) && expr.name.text === 'fetch'))
      )
        error(node, '接口常量和网络请求必须由 HTTP 传输层使用')
      if (policy && ts.isIdentifier(expr) && expr.text === 'fetch')
        error(node, '领域规则不得访问基础设施')

      if (
        expr.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(expr) && expr.text === 'require')
      ) {
        const arg = node.arguments[0]
        if (expr.kind === ts.SyntaxKind.ImportKeyword && (!arg || !ts.isStringLiteralLike(arg)))
          error(node, '动态导入应使用明确的静态路径')
        dependency(arg)
      }
      if (
        tier === 'shared' &&
        ((ts.isIdentifier(expr) && expr.text === 'fetch') ||
          (ts.isPropertyAccessExpression(expr) && expr.name.text === 'fetch'))
      )
        error(node, '网络请求应由调用方注入')
    }
    if (
      tier === 'shared' &&
      ts.isIdentifier(node) &&
      ['localStorage', 'sessionStorage', 'indexedDB'].includes(node.text)
    )
      error(node, '共享模块不能直接读取浏览器存档')
    // Standalone SDKs cannot import the repository's contract module.
    // Check their literal endpoints against it during the architecture scan.
    if (tier === 'sdk' && ts.isStringLiteralLike(node) && node.text.startsWith('/api/')) {
      const key = node.text === api.openApps ? 'openApps' : node.text === api.openWork ? 'openWork' : null
      if (!key) error(node, 'SDK 只能调用开放工作接口')
      else used.add(key)
    }
    if (
      (tier === 'frontend' || file.startsWith('backend/src/http/')) &&
      ts.isStringLiteralLike(node) &&
      node.text.startsWith('/api/')
    )
      error(node, '请改用 shared/contracts/api.ts 的接口常量')
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'api' &&
      Object.hasOwn(api, node.name.text)
    )
      used.add(node.name.text)
    ts.forEachChild(node, visit)
  }
  visit(tree)
  return { refs, used, runtime }
}
// Type imports are included in impact analysis but never create a runtime cycle.
export function assertAcyclic(edges) {
  const stack = [],
    active = new Set(),
    checked = new Set()
  function walk(file) {
    if (checked.has(file)) return
    if (active.has(file))
      throw Error('运行时循环依赖 ' + [...stack.slice(stack.indexOf(file)), file].join(' → '))
    active.add(file)
    stack.push(file)
    for (const next of edges.get(file) ?? []) walk(next)
    stack.pop()
    active.delete(file)
    checked.add(file)
  }
  for (const file of edges.keys()) walk(file)
}
export function graph() {
  const edges = new Map(),
    runtimeEdges = new Map(),
    reverse = new Map(),
    front = new Set(),
    sdk = new Set(),
    gate = new Set()
  const paths = areas.flatMap(files).filter((path) => sourcePath(path) === path).sort()
  for (const f of paths) {
    const { refs, used, runtime } = inspect(f, read(f))
    edges.set(f, refs)
    runtimeEdges.set(f, runtime)
    for (const v of used) {
      if (f === 'frontend/infrastructure/transport/http.ts') front.add(v)
      if (f === 'sdk/consors.mjs') sdk.add(v)
      if (f === 'backend/src/http/routes.ts') gate.add(v)
    }
    for (const v of refs) {
      if (!reverse.has(v)) reverse.set(v, new Set())
      reverse.get(v).add(f)
    }
  }
  if (
    routes.size !== Object.keys(api).length ||
    routes.size + 1 !== localPaths.length ||
    station.size !== stationPaths.length ||
    stationPaths.some((p) => !localPaths.includes(p))
  )
    throw Error('接口路径有重复或监听范围不一致')
  assertAcyclic(runtimeEdges)
  for (const [key, path] of Object.entries(api)) {
    const machine = key === 'openWork' || key === 'openApps'
    const present = machine ? sdk.has(key) && !front.has(key) : front.has(key) || ['worker', 'webhook'].includes(key)
    if (!gate.has(key) || !present)
      throw Error('接口缺少调用或处理路径 ' + path)
  }
  return { paths, reverse, edges, runtimeEdges }
}
export function impact(name, { paths, reverse }, catalog) {
  const requested = local(resolve(root, name))
  // Accept paths from impact commands in issue reports predating the move.
  const file = sourcePath(requested
    .replace(/^backend\/(.+)\.mjs$/, 'backend/src/$1.ts')
    .replace(/^shared\/contracts\/(.+)\.mjs$/, 'shared/contracts/$1.ts'))
  if (file.startsWith('..')) throw Error('找不到目录内的文件')
  if (!paths.includes(file) && !reverse.has(file) && !existsSync(resolve(root, file)))
    throw Error('找不到文件 ' + file)
  const seen = new Set([file])
  for (const path of seen) for (const ref of reverse.get(path) || []) seen.add(ref)
  const direct = [],
    upstream = [],
    tests = new Set()
  for (const [id, m] of Object.entries(catalog.modules)) {
    const all = [...m.files.map(sourcePath), ...m.tests]
    if (all.includes(file)) direct.push(id)
    else if (all.some((p) => seen.has(p))) upstream.push(id)
    else continue
    m.tests.forEach((t) => tests.add(t))
  }
  return { direct, upstream, tests: [...tests].sort() }
}
if (isEntry(import.meta.url)) {
  const graphData = graph()
  if (process.argv[2] === '--impact') {
    if (!process.argv[3]) throw Error('用法 npm run impact -- shared/model.ts')
    const r = impact(process.argv[3], graphData, JSON.parse(read('specs/catalog.json')))
    console.log('设计直接引用', r.direct.join(' ') || '无')
    console.log('依赖链涉及', r.upstream.join(' ') || '无')
    console.log(
      r.tests.length
        ? '按 agent.md 分模块回归，每次选择一个模块的相关用例。候选文件如下。\n' +
            r.tests.join('\n') +
            "\n替换用例名和文件名后执行 node --test --test-concurrency=1 --test-name-pattern='用例名' tests/文件名.test.mjs"
        : '当前索引未关联测试，请人工核对。',
    )
  } else
    console.log(
      '已核对 ' +
        graphData.paths.length +
        ' 个源模块和 ' +
        routes.size +
        ' 个接口的依赖与调用方向。',
    )
}
