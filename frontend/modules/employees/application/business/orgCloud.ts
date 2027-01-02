import { action, type BusinessContext, type BusinessModule } from './contracts'
import { approval, appendCompany, currentWorkspace, pick } from './orgSupport'
import { flag, positive, saveText } from './projectSupport'
import type { Effect } from '../../../../../shared/application/autonomy'
import { devices } from './orgDevices'
import { restore } from '../../../../../shared/domain/office/model'
import { planMerge, type Decisions } from '../../../platform/application/sync'
import {
  checkItem, cloudPost, cloudToken, currentSession, inspectSnapshot, linkedSnapshot, prepareSnapshot, pushCommand,
  readLink, saveLink, setSession, type CloudItem, type CloudPreview, type CloudSession,
} from '../../../platform/application/cloud'

const host = () => typeof location === 'undefined' ? '' : location.origin
const stale = '同步站或登录会话已改变，请核对后重试。'
const invalid = '同步站回执不匹配，请先核对状态。'

export function accountScope(ctx: BusinessContext) {
  const account = currentSession()
  if (!account) throw Error('请先授权登录同步站，勿把口令写在对话中。')
  const origin = host()
  const verify = (signal: AbortSignal) => {
    signal.throwIfAborted()
    if (origin !== host() || currentSession() !== account || !ctx.ports.current()) throw Error(stale)
  }
  const read = async <T>(data: object, signal = ctx.signal) => {
    verify(signal)
    const response = await cloudPost<T>({ ...data, session: account.session },
      AbortSignal.any([signal, AbortSignal.timeout(15000)]))
    verify(signal)
    return response
  }
  // The sync station is outside the company. Each caller fixes the effect.
  const confirm = (preview: string[], execute: (signal: AbortSignal) => Promise<string>, effect?: Effect) =>
    approval([origin + ' · ' + account.username, ...preview], async signal => {
      verify(signal)
      return execute(signal)
    }, effect)
  return { account, read, verify, confirm }
}

function auth(op: 'register' | 'login') {
  return action(op === 'login' ? '用本人在授权栏填写的凭据登录同步站' : '使用授权栏凭据注册并登录同步站',
    'device?', ({ ports }, { device }) => {
      const credentials = ports.cloudAuth?.()
      if (!credentials?.username || !credentials.password) throw Error('请在独立授权栏填写同步站凭据，请勿在需求中输入密码。')
      const entry = { ...credentials }
      if (currentSession()) throw Error('请先退出当前账号。')
      const origin = host()
      const verify = () => {
        const now = ports.cloudAuth?.()
        if (!now || entry.username !== now.username || entry.password !== now.password || entry.invite !== now.invite ||
          currentSession() || host() !== origin || !ports.current()) throw Error(stale)
      }
      return approval([op === 'login' ? '登录同步站' : '注册并登录同步站', origin, entry.username, device ?? '未命名设备'], async signal => {
        verify()
        const user = await cloudPost<CloudSession>({ action: op, device, username: entry.username,
          password: entry.password, invite: op === 'register' ? entry.invite || undefined : undefined }, signal)
          .catch(() => { throw Error('同步站未确认登录，请核对凭据及连接。') })
        signal.throwIfAborted()
        verify()
        if (user?.username?.normalize('NFKC').trim().toLowerCase() !== entry.username.normalize('NFKC').trim().toLowerCase())
          throw Error(invalid)
        setSession(user)
        return '已登录同步站。'
      }, 'external')
    })
}

type Scope = ReturnType<typeof accountScope>
type Device = { id: string; device: string; expires: number; current: boolean }
type Revision = { raw: string; item: CloudItem }
type Inspection = { job: null | { version: number; status: string; due: number; report?: string } }
async function catalog(scope: Scope) {
  return (await scope.read<{ items: CloudItem[] }>({ action: 'list' })).items.map(checkItem)
}
const description = (snap: CloudPreview) =>
  snap.name + ' · ' + snap.staff + ' 人 · ' + snap.tasks + ' 工作单 · ' + snap.projects + ' 项目 · ' + snap.bytes + ' 字节'

async function pull(scope: Scope, id: string, version?: number) {
  const result = await scope.read<Revision>({ action: version ? 'revision' : 'pull', id, version })
  if (checkItem(result.item).id !== id || (version && result.item.version !== version)) throw Error(invalid)
  return { item: result.item, snap: inspectSnapshot(result.raw, result.item) }
}

function copy(ctx: BusinessContext, scope: Scope, snap: CloudPreview, source: CloudItem,
  keepLink: boolean, details: string[] = []) {
  const { c, ports } = ctx
  const next = restore(snap.raw, currentWorkspace(ports, c.id).current().companies)
  // No effect: this adds another company to the save from the cloud. The owner is asked.
  return scope.confirm(['从云端 v' + source.version + ' 导入独立副本', description(snap), ...details, '新公司 · ' + next.name],
    async () => {
      appendCompany(ports, c.id, next)
      const saved = !keepLink || saveLink(next.id, source, next, snap.name)
      return '已导入 ' + next.name + (saved ? '' : '，关联仅在本页有效。')
    })
}

function inspection(op: 'queue' | 'cancel' | 'status') {
  const labels = { queue: '安排云端巡检，delay 为 0、60 或 3600 秒', cancel: '取消云端巡检', status: '检查巡检状态，report=yes 给本人显示巡检报告' }
  const fields = { queue: 'id version delay?', cancel: 'id version', status: 'id version report?' }
  return action(labels[op], fields[op], async (ctx, a) => {
    const scope = accountScope(ctx)
    const version = positive(a.version)
    const delay = Number(pick(['0','60','3600'], a.delay ?? '0'))
    const run = async (signal: AbortSignal) => {
      const { job } = await scope.read<Inspection>({ action: 'inspection', op, id: a.id, version, delay }, signal)
      if (job && job.version !== version) throw Error(invalid)
      return job
    }
    if (op === 'status') {
      const job = await run(ctx.signal)
      if (flag(a.report) && job?.report) {
        const text = job.report
        return scope.confirm(['向本人显示巡检报告 · ' + a.id + ' v' + version], async signal => {
          if ((await run(signal))?.report !== text) throw Error('巡检报告已变化。')
          return text
        }, 'read')
      }
      return { observation: { job: job && { version, status: job.status, due: job.due } } }
    }
    const summary = op === 'queue' ? '安排云端巡检 · 延迟 ' + delay + ' 秒' : labels.cancel
    return scope.confirm([summary, a.id + ' v' + version], async signal => {
      const job = await run(signal)
      if (!job || (op === 'cancel' && job.status !== 'cancelled')) throw Error(invalid)
      return summary + ' · ' + job.status
    }, op === 'queue' ? 'external' : 'delete')
  })
}

export const cloud: BusinessModule = {
  id: 22, name: '云端同步',
  scope: '设备交接先用 handoffs 无参数查询，candidates 是本机可分享工单，links 是当前账号已分享工单，空数组表示没有，查询到此结束。明确要求分享才用 share，传 candidates 的 id。其余交接动作使用 links 的 id，handoff 看进展，evidence 补料另传 text，approve 批准或拒绝本次调用另传 decision=allow 或 deny，unshare 撤销。同步站状态与登录情况用 status。本人核验连接码用 station。两者均无参数，连接码仅向本人展示。首次注册新账号用 register，已有账号登录用 login，可填设备名 device，凭据只从独立授权栏读取。logout 只退出本机且无参数。撤销另一台设备的登录，须先用 devices 核对非当前设备，再用 disconnect 指定该设备的 id。push 无参数，按本机关联上传或更新。合并关联的新版用 merge，不传 id 或版本。另存历史副本用 pull，传快照目录 list 中的 id 和 version。history 查版本，巡检 queue/cancel/inspect 还需版本 version，延迟 delay 用秒',
  actions: {
    ...devices,
    status: action('查询同步站可用性和本机快照关联，连接码仅供本人核对', '', ({ c }) => ({
      observation: { available: typeof document !== 'undefined' && cloudToken(), loggedIn: !!currentSession(), linked: readLink(c.id)?.version },
    })),
    station: action('本人核验同步站连接码', '', () => approval(['核验同步站 · ' + host()], async signal => {
      const { station } = await cloudPost<{ station: string }>({ action: 'station' }, signal)
      if (typeof station !== 'string' || !station) throw Error(invalid)
      return '同步站连接码 · ' + station
    }, 'read')),
    register: auth('register'), login: auth('login'),
    logout: action('退出当前同步站账号', '', ctx => {
      const scope = accountScope(ctx)
      return scope.confirm(['退出同步站'], async signal => {
        if (!(await scope.read<{ ok: boolean }>({ action: 'logout' }, signal)).ok) throw Error(invalid)
        setSession()
        return '已退出同步站。'
      }, 'authority')
    }),
    devices: action('本账号设备摘要', '', async ctx => ({
      observation: (await accountScope(ctx).read<{ devices: Device[] }>({ action: 'devices' })).devices
        .map(({ id, device, current, expires }) => ({ id, device, current, expires })),
    })),
    disconnect: action('撤销本账号另一设备登录', 'id', async (ctx, { id }) => {
      const scope = accountScope(ctx)
      const entry = (await scope.read<{ devices: Device[] }>({ action: 'devices' })).devices.find(d => d.id === id && !d.current)
      if (!entry) throw Error('请核对有效的其他登录。')
      return scope.confirm(['撤销登录 · ' + entry.device + ' · ' + id], async signal => {
        const { devices } = await scope.read<{ devices: Device[] }>({ action: 'disconnect', id }, signal)
        if (!devices.some(d => d.current) || devices.some(d => d.id === id)) throw Error(invalid)
        return '已撤销指定设备的登录，原有本机副本保留。'
      }, 'authority')
    }),
    list: action('查询本账号快照目录，不含原文', '', async ctx => ({
      observation: (await catalog(accountScope(ctx))).map(({ id, name, version, updated, bytes }) => ({ id, name, version, updated, bytes })),
    })),
    history: action('查询指定云端快照的历史版本', 'id', async (ctx, { id }) => {
      const result = await accountScope(ctx).read<{ current: number; items: CloudItem[] }>({ action: 'history', id })
      return { observation: { current: result.current, versions: result.items.map(item => {
        if (checkItem(item).id !== id || item.version >= result.current) throw Error(invalid)
        return { version: item.version, updated: item.updated, bytes: item.bytes }
      }) } }
    }),
    export: action('下载本机脱敏同步副本', '', ({ c }) => {
      const snap = prepareSnapshot(c)
      return saveText(snap.name + '.json', snap.raw, [description(snap), '包含工作和文件正文，请妥善保管。'])
    }),
    push: action('上传当前公司到登录账号，已有同一关联按原版本更新', '', async ctx => {
      const scope = accountScope(ctx)
      const link = readLink(ctx.c.id)
      const target = link ? (await catalog(scope)).find(item => item.id === link.id) : undefined
      const snap = linkedSnapshot(ctx.c, link)
      const command = pushCommand(scope.account.session, snap.raw, link, target)
      return scope.confirm([link ? '更新关联快照 v' + link.version : '新建云端快照', description(snap),
        '将上传可恢复的公司资料、工作和文件正文，不含本机凭据和临时授权。'], async signal => {
        if (readLink(ctx.c.id) !== link) throw Error('快照关联已变。')
        const response = await scope.read<{ item: CloudItem }>({ ...command, retain: !!target }, signal)
        const item = checkItem(response.item)
        if (item.version !== command.base + 1 || item.name !== snap.name || item.bytes !== snap.bytes ||
          (link && item.id !== link.id)) throw Error(invalid)
        const saved = saveLink(ctx.c.id, item, ctx.c)
        return '云端已确认 v' + item.version + (saved ? '' : '，关联仅在本页有效。')
      }, 'external')
    }),
    pull: action('最新或指定历史版本另存为本机副本，历史副本不绑定云端', 'id version?', async (ctx, a) => {
      const scope = accountScope(ctx)
      const { snap, item } = await pull(scope, a.id, a.version ? positive(a.version) : undefined)
      return copy(ctx, scope, snap, item, !a.version)
    }),
    merge: action('合并当前关联的云端新版，冲突时 choices 为按冲突序号排列的 local/remote/both 逗号列表', 'choices?', async (ctx, a) => {
      const scope = accountScope(ctx)
      const link = readLink(ctx.c.id)
      if (!link) throw Error('当前公司没有关联的快照。')
      const base = await pull(scope, link.id, link.version)
      const latest = await pull(scope, link.id)
      if (latest.item.version <= link.version) throw Error('没有更新版本。')
      const plan = planMerge(base.snap.raw, linkedSnapshot(ctx.c, link).raw, latest.snap.raw)
      const choices = a.choices?.split(',') ?? []
      if (choices.length !== plan.conflicts.length)
        return { observation: { conflicts: plan.conflicts.map(({ both }, i) => ({ index: i + 1, both })) } }
      const decisions: Decisions = Object.create(null)
      const details = plan.conflicts.map((item, i) => {
        decisions[item.key] = pick(['local', 'remote', 'both'] as const, choices[i])
        return item.title + ' · ' + choices[i] + ' · 本机 ' + item.local + ' · 云端 ' + item.remote
      })
      return copy(ctx, scope, plan.combine(decisions), latest.item, true, details)
    }),
    inspect: inspection('status'), queue: inspection('queue'), cancel: inspection('cancel'),
  },
}
