import { action, type BusinessContext, type BusinessModule } from './contracts'
import { accountScope } from './orgCloud'
import { material } from './resourceSupport'
import { pick } from './orgSupport'
import { positive, download } from './projectSupport'
import { uid } from '../../../../../shared/domain/office/journal'
import { getTenant, setTenant } from '../../../organization/hooks/enterprise'
import { tenantMatrix, tenantReport, tenantRoles, tenantActions, type TenantInbox, type TenantDetail } from '../../../organization/application/tenants'
import { estimateBill, billCsv, hostedCheckoutUrl, formatUsd, type BillingStatement } from '../../../organization/application/billing'
import { dispatchProblem, dispatchPending, type DispatchJob, type DispatchQueue, type DispatchNode } from '../../../platform/application/workers'
import { officeDraft, downloadOffice } from '../../../tools/application/integrations'
import type { Effect } from '../../../../../shared/application/autonomy'

const invalid = '组织回执不一致，请核对账号、组织和原操作。'
function workspace(ctx: BusinessContext) {
  const scope = accountScope(ctx)
  const selected = getTenant()
  function verify(signal: AbortSignal) {
    scope.verify(signal)
    if (getTenant() !== selected) throw Error('已切换组织，请重新核对。')
  }
  async function request<T>(module: 59 | 60 | 61, command: object, signal = ctx.signal) {
    verify(signal)
    const result = await scope.read<T>({ action: 'enterprise', module, command }, signal)
    verify(signal)
    return result
  }
  function confirm(preview: string[], execute: (signal: AbortSignal) => Promise<string>, effect?: Effect) {
    return scope.confirm(preview, async signal => {
      verify(signal)
      return execute(signal)
    }, effect)
  }
  async function details(tenant: string, signal = ctx.signal) {
    const row = await request<{ tenant: TenantDetail }>(59, { op: 'get', tenant }, signal)
    if (row.tenant?.id !== tenant || !Number.isSafeInteger(row.tenant.version)) throw Error(invalid)
    return row.tenant
  }
  return { selected, request, details, confirm }
}

type Org = ReturnType<typeof workspace>
type Response59 = { tenant?: TenantDetail; ok?: boolean }
function inviteReply(op: 'join' | 'decline') {
  return action(tenantActions[op], 'invitation', async (ctx, { invitation }) => {
    const cloud = workspace(ctx)
    const inbox = await cloud.request<TenantInbox>(59, { op: 'list' })
    const item = inbox.invitations.find(r => r.id === invitation && r.expires > Date.now())
    if (!item) throw Error('组织邀请不存在或已过期。')
    return cloud.confirm([tenantActions[op] + ' · ' + item.name, item.inviter, item.role], async signal => {
      const response = await cloud.request<Response59>(59, { op, invitation }, signal)
      if (op === 'join' ? !response.tenant?.id : response.ok !== true) throw Error(invalid)
      return tenantActions[op] + ' · ' + item.name
    }, 'external')
  })
}

type MemberAction = 'department' | 'editDepartment' | 'removeDepartment' | 'invite' | 'update' | 'cancel' | 'revoke' | 'leave'
// The organization lives on the sync station and is shared with other accounts.
const memberEffects: Record<MemberAction, Effect> = {
  department: 'external', editDepartment: 'external', cancel: 'external',
  invite: 'authority', update: 'authority',
  removeDepartment: 'delete', revoke: 'delete', leave: 'delete',
}
function memberAction(op: MemberAction, fields = '') {
  return action(tenantActions[op] + (fields.includes('role') ? '，角色 admin/operator/finance/viewer，未指定部门时归属根级' : ''),
    'tenant version ' + fields, async (ctx, { tenant, version, ...params }) => {
      const cloud = workspace(ctx)
      const item = await cloud.details(tenant)
      if (item.version !== positive(version) || (op !== 'leave' && !item.permissions.includes('manage')))
        throw Error('组织版本或管理权限已变化。')
      const values = op === 'department' || op === 'editDepartment'
        ? { ...params, parent: params.parent ?? null } : op === 'invite' || op === 'update'
          ? { ...params, department: params.department ?? null } : params
      const label = tenantActions[op] + ' · ' + item.name
      const invitation = op === 'cancel' && item.pending.find(i => i.id === params.invitation && i.expires > Date.now())
      if (op === 'cancel' && !invitation) throw Error('请用 inspect 核对组织的 pending，撤销时在 invitation 填写对应邀请编号。')
      return cloud.confirm([label, tenant + ' v' + version, JSON.stringify(values),
        ...(invitation ? [invitation.username, invitation.role] : []),
        '撤销权限可能同时清理邀请、节点和未完成任务。'], async signal => {
        const result = await cloud.request<Response59>(59, { op, tenant, version: item.version, ...values }, signal)
        if (op === 'leave') {
          if (result.ok !== true) throw Error(invalid)
          if (cloud.selected === tenant) setTenant('')
        } else if (result.tenant?.id !== tenant || result.tenant.version <= item.version) throw Error(invalid)
        return label
      }, memberEffects[op])
    })
}

const tenants: BusinessModule = {
  id: 59, name: '企业组织', related: [60,61],
  scope: '同步站企业账号。创建独立企业组织用 create 和 name。设为当前企业组织用 select，传 tenant，不切换本机公司。list 可按 name 查组织编号和收到的邀请，省略则列出全部，inspect 用组织编号 tenant 查成员、部门、待处理邀请及最新版本 version。修改组织用 tenant 和 version。新增企业部门用 department 和 name，编辑用 editDepartment、id 和 name。邀请成员提供 username、role 及可选的 department 编号，收到的组织成员邀请在 list 的 invitations 里，decline 拒绝、join 接受，只填 invitation 邀请编号。多人协作单的邀请另办',
  actions: {
    roles: action('查询角色权限矩阵，实际操作以服务授权为准', '', () => ({ observation: { tenantRoles, tenantMatrix } })),
    list: action('登录账号的组织、权限、邀请，可按组织名称筛选。后续 tenant 用返回的组织 id', 'name?', async (ctx, { name }) => {
      const org = workspace(ctx)
      const { tenants, invitations } = await org.request<TenantInbox>(59, { op: 'list' })
      const matches = (row: { name: string }) => !name || row.name.includes(name)
      return { observation: { current: org.selected, tenants: tenants.filter(matches), invitations: invitations.filter(matches) } }
    }),
    inspect: action('查成员、部门、待处理邀请和权限；仅返回可见组织', 'tenant', async (ctx, { tenant }) => {
      const { id, name, version, permissions, members, departments, pending } = await workspace(ctx).details(tenant)
      return { observation: { id, name, version, permissions, members, departments, pending } }
    }),
    select: action('切换本页当前组织', 'tenant', async (ctx, { tenant }) => {
      const org = workspace(ctx)
      const item = await org.details(tenant)
      return org.confirm(['选择组织 · ' + item.name, tenant], async signal => {
        await org.details(tenant, signal)
        setTenant(tenant)
        return '已选择组织 · ' + item.name
      }, 'local')
    }),
    create: action('创建组织', 'name', (ctx, { name }) => {
      const org = workspace(ctx)
      return org.confirm(['创建组织 · ' + name], async signal => {
        const row = await org.request<Response59>(59, { op: 'create', name }, signal)
        if (!row.tenant?.id || row.tenant.role !== 'owner') throw Error(invalid)
        return '已创建组织 · ' + row.tenant.id
      }, 'external')
    }),
    department: memberAction('department', 'name parent?'), editDepartment: memberAction('editDepartment', 'id name parent?'),
    removeDepartment: memberAction('removeDepartment', 'id'), invite: memberAction('invite', 'username role department?'),
    update: memberAction('update', 'username role department?'), revoke: memberAction('revoke', 'username'),
    cancel: memberAction('cancel', 'invitation'), leave: memberAction('leave'), join: inviteReply('join'), decline: inviteReply('decline'),
    audit: action('下载本次组织审计记录，账号按本次导出匿名化', 'tenant', async (ctx, { tenant }) => {
      const org = workspace(ctx)
      const item = await org.details(tenant)
      if (!item.events.length) throw Error('没有可见审计记录。')
      return org.confirm(['下载匿名审计 · ' + item.name, item.events.length + ' 条'], async signal => {
        const row = await org.details(tenant, signal)
        if (row.version !== item.version || JSON.stringify(row.events) !== JSON.stringify(item.events)) throw Error(invalid)
        return download('组织审计.json', JSON.stringify(tenantReport(row.events), null, 2))
      }, 'local')
    }),
  },
}

function queue(org: Org, tenant: string, signal?: AbortSignal) {
  return org.request<DispatchQueue>(60, { tenant, op: 'list' }, signal)
}

function updateJob(op: 'cancel' | 'local') {
  const label = op === 'local' ? '本站处理队首任务，成功交付计量 1 单位' : '取消任务并终止租约'
  return action(label, 'tenant job', async (ctx, { tenant, job }) => {
    const org = workspace(ctx)
    const state = await queue(org, tenant)
    const item = state.jobs.find(j => j.id === job)
    if (!state.dispatch || !item || !dispatchPending(item) || (op === 'local' && (!state.manage || state.next !== job)))
      throw Error('队首任务或调度权限不符。')
    // Local processing delivers to the organization and is metered.
    return org.confirm([label, tenant, item.name, job], async signal => {
      const answer = await org.request<{ job: DispatchJob }>(60,
        { tenant, op, job, ...(op === 'local' ? { approved: true } : {}) }, signal)
      if (answer.job?.id !== job || answer.job.status !== (op === 'local' ? 'done' : 'cancelled')) throw Error(invalid)
      return '任务 ' + job + ' · ' + answer.job.status
    }, op === 'local' ? 'external' : 'delete')
  })
}

const workers: BusinessModule = {
  id: 60, name: '分布式调度', related: [59],
  scope: '所有操作都需要 tenant，必须先查企业组织模块 59 的 list 取得组织 id，不能填组织名称。调度 list 只传 tenant，查节点和任务编号。操作节点另传 node，操作任务另传 job。submit 另需 name、goal、kind 和原文 text 或文件 file，summary 表示原文摘录。一次提交即新增一份排队任务，收到回执后不再重复提交',
  actions: {
    list: action('查节点、队首、队列状态和可用调度权限，不读交付正文', 'tenant', async (ctx, { tenant }) => {
      const { dispatch, manage, nodes, jobs, next } = await queue(workspace(ctx), tenant)
      return { observation: { dispatch, manage, nodes, next,
        jobs: jobs.map(({ id, name, status, kind, attempts }) => ({ id, name, status, kind, attempts })) } }
    }),
    register: action('注册可信节点并下载一次性密钥，只有本人能保存', 'tenant name', async (ctx, { tenant, name }) => {
      const org = workspace(ctx)
      if (!(await queue(org, tenant)).manage) throw Error('需要管理节点的权限。')
      const filename = 'Consors-node-key.txt'
      return org.confirm(['注册节点 · ' + tenant + ' · ' + name, '即将下载 ' + filename,
        '密钥仅本次可取。请私密保管，下载被阻止时先撤销该节点，勿重复注册。'], async signal => {
        const response = await org.request<{ node: DispatchNode; key: string }>(60, { tenant, op: 'register', name }, signal)
        if (response.node?.name !== name.trim() || !/^[a-f0-9]{64}$/.test(response.key)) throw Error(invalid)
        const message = download(filename, response.key)
        return '已注册节点 · ' + response.node.id + '。' + message + '下载失败请撤销节点。'
      }, 'authority')
    }),
    revoke: action('撤销节点', 'tenant node', async (ctx, { tenant, node }) => {
      const org = workspace(ctx)
      const state = await queue(org, tenant)
      const item = state.nodes.find(n => n.id === node && !n.revoked)
      if (!state.manage || !item) throw Error('节点或权限无效。')
      return org.confirm(['撤销节点 · ' + item.name, tenant, node], async signal => {
        if (!(await org.request<{ ok: boolean }>(60, { tenant, node, op: 'revoke' }, signal)).ok) throw Error(invalid)
        return '已撤销节点 · ' + node
      }, 'authority')
    }),
    submit: action('派发授权文本，kind 选 seats 两厅核算或 summary 原文摘录。原文 text 或 file 文件编号或 attachment', 'tenant name text? file? goal kind', async (ctx, a) => {
      const org = workspace(ctx)
      const text = await material(ctx, { body: a.text, file: a.file }, 12000)
      const input = { kind: pick(['seats', 'summary'] as const, a.kind), name: a.name, goal: a.goal, text, requestId: uid() }
      const error = dispatchProblem(input)
      if (error) throw Error(error)
      if (!(await queue(org, a.tenant)).dispatch) throw Error('当前组织没有调度权。')
      return org.confirm(['发送至组织节点 · ' + a.tenant, input.requestId + ' · ' + input.kind, a.name, a.goal, text,
        '成功交付计量 1 单位。'], async signal => {
        const result = await org.request<{ job: DispatchJob }>(60, { tenant: a.tenant, op: 'submit', ...input }, signal)
        if (!result.job?.id || result.job.name !== a.name || result.job.kind !== a.kind) throw Error(invalid)
        return '节点队列已接单 · ' + result.job.id
      }, 'external')
    }),
    cancel: updateJob('cancel'), local: updateJob('local'),
    download: action('核对并下载节点交稿，可选 md/docx/xlsx', 'tenant job format?', async (ctx, a) => {
      const org = workspace(ctx)
      const format = pick(['md', 'docx', 'xlsx'] as const, a.format ?? 'md')
      async function locate(signal?: AbortSignal) {
        const state = await queue(org, a.tenant, signal)
        const row = state.jobs.find(j => j.id === a.job && j.status === 'done')
        if (!state.dispatch || !row?.text) throw Error('无权读取或交付不可用。')
        return row
      }
      const job = await locate()
      return org.confirm(['下载交稿 · ' + a.tenant, job.name + ' · ' + format, job.text], async signal => {
        if ((await locate(signal)).text !== job.text) throw Error(invalid)
        if (format === 'md') return download(job.name + '.md', job.text)
        downloadOffice(officeDraft({ title: job.name, body: job.text }, format))
        return '已请求下载交付文件，请核对浏览器下载记录。'
      }, 'local')
    }),
  },
}

async function bill(org: Org, tenant: string, signal?: AbortSignal) {
  const result = await org.request<BillingStatement>(61, { op: 'summary', tenant }, signal)
  if (result.tenant !== tenant || !Number.isSafeInteger(result.revision)) throw Error(invalid)
  return result
}

function billingChange(op: 'sync' | 'cancel' | 'checkout') {
  const label = { sync: '上报用量', cancel: '到期取消续订', checkout: '创建结账链接并打开支付平台，支付须本人完成' }[op]
  return action(label, 'tenant', async (ctx, { tenant }) => {
    const org = workspace(ctx)
    const row = await bill(org, tenant)
    if (row.mode === 'off' || (op === 'sync' && !row.ready)) throw Error('服务未开通或无待上报用量。')
    const { base, included, extra } = row.plan
    // Payment, usage reporting and subscription changes go to the billing platform.
    return org.confirm([label, tenant + ' · ' + row.mode + ' · v' + row.revision,
      '基础费 ' + formatUsd(base) + '，含 ' + included + ' 单位，超出每单位 ' + formatUsd(extra),
      '本期用量 ' + row.cycleUnits + '，可上报 ' + row.ready + '，估算 ' + formatUsd(row.estimateCents)], async signal => {
      const response = await org.request<BillingStatement | { url: string }>(61, {
        op, tenant, approved: true, revision: row.revision, ...(op === 'sync' ? { quote: row.quote } : {}),
      }, signal)
      if (op === 'checkout' && 'url' in response) {
        const link = document.createElement('a')
        link.href = hostedCheckoutUrl(response.url)
        link.target = '_blank'
        link.rel = 'noopener noreferrer'
        link.referrerPolicy = 'no-referrer'
        link.click()
        return '已请求打开结账页，付款和订阅状态请以平台回执为准。'
      }
      if (!('tenant' in response) || response.tenant !== tenant || op === 'checkout') throw Error(invalid)
      return label + ' · ' + response.status
    }, 'external')
  })
}

const billing: BusinessModule = {
  id: 61, name: '订阅与计费', related: [59],
  scope: '企业订阅。通过企业组织列表查询组织编号 tenant。用量试算 estimate 只填单位数 units，模型词元估价另查模型中心', actions: {
    estimate: action('按示例套餐离线试算美元美分，不发起结账', 'units', (_, { units }) => {
      const estimate = estimateBill(units)
      if (!estimate) throw Error('用量须为 0 至 99999999 的整数。')
      return { observation: { exampleOnly: true, ...estimate } }
    }),
    summary: action('核对账期、套餐、用量、估算、续订状态和近月实付', 'tenant', async (ctx, { tenant }) => {
      const { period, status, mode, units, plan, estimateCents, cycleUnits, pending, ready, cancelAtEnd, history, receipts } =
        await bill(workspace(ctx), tenant)
      return { observation: { period, status, mode, units, plan, estimateCents, cycleUnits, pending, ready, cancelAtEnd,
        history, receipts } }
    }),
    export: action('下载本组织最近有记录月份的匿名用量表', 'tenant', async (ctx, { tenant }) => {
      const org = workspace(ctx)
      const old = await bill(org, tenant)
      return org.confirm(['导出月用量 · ' + tenant, old.history.length + ' 个月'], async signal => {
        const fresh = await bill(org, tenant, signal)
        if (fresh.revision !== old.revision || billCsv(fresh) !== billCsv(old)) throw Error(invalid)
        return download('月用量.csv', billCsv(old), 'text/csv;charset=utf-8')
      }, 'local')
    }),
    checkout: billingChange('checkout'), sync: billingChange('sync'), cancel: billingChange('cancel'),
  },
}

export const orgEnterprise = [tenants, workers, billing]
