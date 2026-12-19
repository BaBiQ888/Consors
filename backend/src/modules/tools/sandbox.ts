import { createHash } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import { sandboxItems } from '../../../../shared/contracts/sandbox.ts'
import { handleDynamic, origins } from './browser.ts'
import { handleDesktop } from './desktop.ts'
import { handleRuntime } from './runtime.ts'
import { type Environment, exact, integer, list, record } from './input.ts'

type Item = { tool: string }
type Invoke = (command: unknown, signal?: AbortSignal) => Promise<unknown>
interface Ports {
  browse: Invoke
  desktop: Invoke
  runtime: Invoke
}
interface Request {
  item: Item
  args: Record<string, unknown>
  company: string
  owner: string
  root: string
  taskId: string
  space?: string
  env?: Environment
  signal?: AbortSignal
  verify(): void
  requestTakeover?(): void
}

const digest = (text: string) => createHash('sha256').update(text).digest('hex')
const secret = /密码|口令|验证码|私钥|令牌|password|passcode|api[-_]?key|authorization|cookie|secret|token|bearer\s|(?:sk-|ghp_|github_pat_)[\w-]{5}/iu
const manual = /登录|登陆|支付|付款|下单|提交订单|银行卡|二次验证|captcha|checkout|payment|sign[ -]?in|log[ -]?in|one.time.code/iu
const ticket = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{48}$/.test(value)
function check(value: unknown): asserts value {
  if (!value) throw Error('沙箱授权、参数或回执无效，请核对本次操作。')
}

export function sandboxApproval(item: Item, env: Environment = process.env) {
  const allowed = sandboxItems.find((entry) => entry.tool === item.tool)
  check(env.CONSORS_EMPLOYEE_SANDBOX === '1' && allowed && isDeepStrictEqual(item, allowed))
  const site = item.tool === 'browse_public'
  const config = site
    ? [origins(env), env.CONSORS_PLAYWRIGHT_PATH, env.CONSORS_CHROMIUM_PATH]
    : item.tool === 'workspace_stats' ? [env.CONSORS_M44_NODE_IMAGE] : []
  return {
    origin: 'local://consors/sandbox',
    label: allowed.name + ' · 服务所在机器',
    binding: digest(JSON.stringify([allowed, config])),
  }
}

// Follow a link only if the freshly observed public homepage still offers
// exactly that same path. No arbitrary query strings, selectors or form data.
function path(value: unknown): value is string {
  return typeof value === 'string' && /^\/[A-Za-z0-9_./-]{0,159}$/.test(value) &&
    !value.includes('//') && !value.includes('..') && !secret.test(value) && !manual.test(value)
}
function validate(tool: string, args: Record<string, unknown>, env: Environment) {
  if (tool === 'browse_public') {
    if (Object.hasOwn(args, 'follow')) check(exact(args, ['origin', 'follow']) && path(args.follow))
    else check(exact(args, ['origin']))
    check(typeof args.origin === 'string' && origins(env).includes(args.origin))
  } else if (tool === 'desktop_text') {
    check(exact(args, ['name', 'text', 'mode']) &&
      typeof args.name === 'string' && /^[\p{L}\p{N}_-]{1,48}$/u.test(args.name) &&
      typeof args.text === 'string' && args.text.trim() && args.text.length <= 4000 &&
      !secret.test(args.name + ' ' + args.text) &&
      (args.mode === 'save' || args.mode === 'reveal'))
  } else {
    check(tool === 'workspace_stats' && exact(args, ['values']) &&
      list(args.values) && args.values.length > 0 && args.values.length <= 256 &&
      args.values.every((n) => integer(n) && Math.abs(n) <= 1e9))
  }
}

// The scheduler signs only valid arguments, before persisting an approval.
export function sandboxBinding(item: Item, env: Environment = process.env, args?: Record<string, unknown>) {
  const { binding } = sandboxApproval(item, env)
  if (args) validate(item.tool, args, env)
  return binding
}

async function page(browse: Invoke, origin: string, suffix: string, signal: AbortSignal) {
  const view = await browse({ action: 'open', site: origin + suffix, confirmed: true }, signal)
  check(record(view) && ticket(view.session))
  try {
    signal.throwIfAborted()
    check(view.kind === 'web' && view.origin === origin && typeof view.url === 'string' &&
      new URL(view.url).origin === origin && typeof view.title === 'string' &&
      typeof view.text === 'string' && list(view.labels) && view.labels.length <= 12)
    const content = view.title + '\n' + view.text
    if (secret.test(content) || manual.test(content) || view.takeover === true) return
    const links = view.labels.flatMap((label) => {
      if (!record(label) || label.kind !== 'click' || typeof label.href !== 'string' ||
        !label.href.startsWith(origin + '/') || typeof label.label !== 'string' ||
        secret.test(label.label) || manual.test(label.label)) return []
      const suffix = label.href.slice(origin.length)
      return path(suffix) ? [{ label: label.label.slice(0, 100), path: suffix }] : []
    })
    return { origin, path: suffix, text: content.slice(0, 2400), links }
  } finally {
    // An aborted work signal must not cancel disposal.
    const closed = await browse({ action: 'close', session: view.session, confirmed: true })
    check(record(closed) && closed.closed === true)
  }
}

async function statistics(runtime: Invoke, values: unknown, signal: AbortSignal, guard: () => void) {
  check(list(values) && values.every(integer))
  const job = {
    language: 'javascript',
    code: "const a=JSON.parse(require('node:fs').readFileSync('input/values.json','utf8')); console.log(JSON.stringify(require('consors-stats').summary(a)))",
    files: [{ name: 'values.json', text: JSON.stringify(values) }],
    packages: ['consors-stats'],
  }
  const preview = await runtime({ action: 'preview', job }, signal)
  check(record(preview) && ticket(preview.token))
  guard()
  const result = await runtime({ action: 'run', token: preview.token, job, confirmed: true }, signal)
  check(record(result) && result.ok === true && typeof result.stdout === 'string' &&
    result.stdout.length <= 256 && result.stderr === '' && list(result.files) && !result.files.length)
  const observed: unknown = JSON.parse(result.stdout)
  const sorted = values.slice().sort((a, b) => a - b)
  const count = sorted.length
  const left = sorted[Math.floor((count - 1) / 2)], right = sorted[Math.floor(count / 2)]
  check(left !== undefined && right !== undefined)
  const expected = { count, total: values.reduce((sum, n) => sum + n, 0), median: (left + right) / 2 }
  check(isDeepStrictEqual(observed, expected))
  return JSON.stringify(expected)
}

async function deliver(desktop: Invoke, request: Request, signal: AbortSignal, guard: () => void) {
  const { company, owner, root, taskId, space, args } = request
  const { name, text, mode } = args
  check(typeof text === 'string' && typeof name === 'string')
  const client = digest(JSON.stringify(['sandbox', space, company, owner, root, taskId])).slice(0, 48)
  const invoke = (command: object) => desktop({ client, company, command }, signal)
  const preview = await invoke({ action: 'preview', name, text, format: 'txt' })
  check(record(preview) && ticket(preview.nonce))
  let nonce: string | undefined = preview.nonce
  try {
    const normalized = text.replace(/\r\n?/g, '\n')
    const hash = digest(normalized)
    check(preview.name === name + '.txt' && preview.digest === hash &&
      preview.size === Buffer.byteLength(normalized))
    guard()
    const receipt = await invoke({ action: 'commit', nonce, approved: true })
    check(record(receipt) && ticket(receipt.nonce))
    nonce = receipt.nonce
    check(receipt.name === preview.name && receipt.digest === hash && receipt.size === preview.size)
    guard()
    if (mode === 'reveal') {
      const shown = await invoke({ action: 'launch', nonce, mode: 'reveal', approved: true })
      check(record(shown) && shown.opened === true)
      nonce = undefined
    }
    return JSON.stringify({ name: preview.name, size: preview.size, digest: hash, mode })
  } finally {
    if (nonce) await desktop({ client, company, command: { action: 'revoke', nonce } })
  }
}

export function createEmployeeSandbox({ browse, desktop, runtime }: Ports) {
  return async (input: Request) => {
    const { item, env = process.env, space, root, taskId, owner, company, verify } = input
    check(space && /^[a-f0-9]{64}$/.test(space) && root && taskId && owner && company)
    const args = structuredClone(input.args)
    const binding = sandboxBinding(item, env, args)
    const deadline = AbortSignal.timeout(35000)
    const signal = input.signal ? AbortSignal.any([deadline, input.signal]) : deadline
    function guard() {
      signal.throwIfAborted()
      verify()
      check(binding === sandboxBinding(item, env, args))
    }
    guard()
    let result: string
    if (item.tool === 'browse_public') {
      const { origin, follow } = args
      check(typeof origin === 'string')
      let observed = await page(browse, origin, '/', signal)
      guard()
      if (observed && typeof follow === 'string') {
        check(observed.links.some((entry) => entry.path === follow))
        observed = await page(browse, origin, follow, signal)
        guard()
      }
      if (!observed) {
        check(input.requestTakeover)
        input.requestTakeover()
        return '网页涉及敏感步骤，已关闭匿名窗口并请求本人接管。'
      }
      result = JSON.stringify({ ...observed, links: follow ? [] : observed.links })
    } else if (item.tool === 'workspace_stats') {
      result = await statistics(runtime, args.values, signal, guard)
    } else {
      result = await deliver(desktop, { ...input, args }, signal, guard)
    }
    guard()
    return result
  }
}

export const employeeSandbox = createEmployeeSandbox({
  browse: (command, signal) => handleDynamic(command, signal, true),
  desktop: handleDesktop, runtime: handleRuntime,
})
