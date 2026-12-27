import { action, type BusinessModule } from './contracts'
import { accountScope } from './orgCloud'
import { copy, material } from './resourceSupport'
import { pick } from './orgSupport'
import { positive, download } from './projectSupport'
import { active, issue, jobId, type Job, type Draft } from '../../../platform/application/cloudTasks'
import { activities, type Order, type Inbox, refOf, canDeliver } from '../../../collaboration/application/collaboration'

type Scope = ReturnType<typeof accountScope>
const invalid = '云端工作回执不匹配，请核对原单。'

async function job(scope: Scope, id: string, signal?: AbortSignal) {
  const response = await scope.read<{ job: Job }>({ action: 'jobs', op: 'get', id }, signal)
  if (response.job?.id !== id) throw Error(invalid)
  return response.job
}

async function order(scope: Scope, id: string, signal?: AbortSignal) {
  const { item } = await scope.read<{ item: Order }>({ action: 'collab', op: 'get', id }, signal)
  if (item?.id !== id || !Number.isSafeInteger(item.version)) throw Error(invalid)
  return item
}

function schedule(scope: Scope, input: Draft) {
  const error = issue(input)
  if (error) throw Error(error)
  return scope.confirm(['云端摘录 · ' + input.title, '延迟 ' + input.delay + ' 秒 · ' + input.id,
    ...(input.workspaceRef ? ['来源协作单 ' + input.workspaceRef.id + ' v' + input.workspaceRef.version] : []),
    input.goal, input.text], async signal => {
    const result = await scope.read<{ job: Job }>({ action: 'jobs', op: 'create', ...input, confirmed: true }, signal)
    if (result.job?.id !== input.id) throw Error(invalid)
    return '云端任务已接单 · ' + input.id
  }, 'external')
}
function modify(op: 'stop' | 'delete') {
  const label = op === 'stop' ? '停止云端工作' : '删除已结束的云端记录'
  return action(label, 'id', async (ctx, { id }) => {
    const scope = accountScope(ctx)
    const previous = await job(scope, id)
    if ((op === 'stop') !== active(previous)) throw Error('任务状态不符。')
    return scope.confirm([label + ' · ' + previous.title, id, '此操作无法撤回。'], async signal => {
      const result = await scope.read<{ job?: Job; deleted?: boolean }>({ action: 'jobs', op, id, confirmed: true }, signal)
      if (op === 'stop' ? result.job?.id !== id || result.job.status !== 'stopped' : result.deleted !== true)
        throw Error(invalid)
      return label + ' · ' + id
    }, 'delete')
  })
}

const jobs: BusinessModule = {
  id: 40, name: '云端任务', related: [41],
  scope: '同步站原文摘录。create 须提供 title、goal 和逐字原文 text 或文件编号 file 二选一，delay 是延迟秒数，立即执行时省略。用 list 取任务 id 和状态，交稿后可转文档或下载。任务有 source 时，交回原多人协作单由模块 41 的 submitJob 办理，传 source 的 id、version 和任务编号 job', actions: {
    list: action('当前账号云任务摘要，可按标题筛选，不返回原文', 'title?', async (ctx, { title }) => {
      const { items } = await accountScope(ctx).read<{ items: Job[] }>({ action: 'jobs', op: 'list' })
      return { observation: items.filter(item => !title || item.title.includes(title)).map(item => ({
        id: item.id, title: item.title, state: item.status, due: item.due, source: item.workspaceRef,
      })) }
    }),
    create: action('同步站摘录，延迟秒数 0/60/3600/86400。原文 text 或 file 文件编号或 attachment', 'title goal text? file? delay?', async (ctx, a) =>
      schedule(accountScope(ctx), { id: jobId(), title: a.title, goal: a.goal,
        text: await material(ctx, { body: a.text, file: a.file }, 12000), delay: Number(a.delay ?? '0') })),
    document: action('将云端任务交稿另存为本公司办公文件', 'id title?', async (ctx, { id, title }) => {
      const scope = accountScope(ctx)
      const old = await job(scope, id)
      if (!old.body || old.status !== 'done') throw Error('任务尚未交稿。')
      return { ...copy(ctx, title ?? old.title, old.body, '云端摘录 ' + id), verify: async (signal: AbortSignal) => {
        const fresh = await job(scope, id, signal)
        if (!fresh.body || fresh.body !== old.body || fresh.status !== 'done') throw Error(invalid)
      } }
    }),
    stop: modify('stop'), delete: modify('delete'),
    download: action('核对并下载已交稿云任务', 'id', async (ctx, { id }) => {
      const scope = accountScope(ctx)
      const old = await job(scope, id)
      if (!old.body || old.status !== 'done') throw Error('任务尚未交稿。')
      return scope.confirm(['下载云端交稿 · ' + old.title, id, old.body], async signal => {
        const fresh = await job(scope, id, signal)
        if (!fresh.body || fresh.body !== old.body || fresh.status !== 'done') throw Error(invalid)
        return download('云端任务-' + id + '.md', fresh.body)
      }, 'local')
    }),
  },
}

type Op = keyof typeof activities | 'delete' | 'decline'
const labels = { ...activities, delete: '删除协作单', decline: '拒绝邀请' }
// Collaboration orders live on the sync station and are shared with other accounts.
const memberOps: readonly Op[] = ['invite', 'assign', 'revoke']
function send(scope: Scope, op: Op, params: object, details: string[], item?: Order) {
  const label = labels[op]
  return scope.confirm([label, ...(item ? [item.title + ' · ' + item.id + ' v' + item.version] : []), ...details],
    async signal => {
      const response = await scope.read<{ item?: Order; ok?: boolean }>({
        action: 'collab', op, ...(item ? refOf(item) : {}), ...params,
      }, signal)
      if (op === 'delete' || op === 'decline') {
        if (response.ok !== true) throw Error(invalid)
        return '已' + label
      }
      const current = response.item
      if (!current?.id || !Number.isSafeInteger(current.version) ||
        (item && (current.id !== item.id || current.version !== item.version + 1))) throw Error(invalid)
      return label + ' · ' + current.id + ' v' + current.version
    }, op === 'delete' ? 'delete' : memberOps.includes(op) ? 'authority' : 'external')
}

function invitation(op: 'join' | 'decline') {
  return action(labels[op] + '，使用邀请编号', 'id', async (ctx, { id }) => {
    const scope = accountScope(ctx)
    const invites = await scope.read<Inbox>({ action: 'collab', op: 'list' })
    const target = invites.invitations.find(i => i.id === id)
    if (!target || target.expires <= Date.now()) throw Error('邀请不可用。')
    return send(scope, op, { id }, [target.creator, target.role, id])
  })
}

// The sender may only act on a single current version. Collaborator text is
// shown to the operator in the consent dialog, never in tool observations.
function edit(op: Exclude<Op, 'join' | 'decline' | 'create'>, fields = '') {
  const hint = op === 'invite' ? '，role 选 editor 或 viewer' : op === 'submit' ? '，使用 text 或 file 文件编号或 attachment' : ''
  return action(labels[op] + hint,
    'id version ' + fields, async (ctx, { id, version, ...args }) => {
      const scope = accountScope(ctx)
      const item = await order(scope, id)
      if (item.version !== positive(version)) throw Error('协作单版本已更改。')
      const allowed = op === 'comment' ? item.role !== 'viewer' : op === 'submit'
        ? canDeliver(item, scope.account.username) : item.role === 'owner'
      if (!allowed) throw Error('当前账号无此协作权限。')
      const params = op === 'submit' ? { text: await material(ctx, { body: args.text, file: args.file }) } : args
      const details = Object.values(params)
      if (op === 'assign' || op === 'revoke') {
      const name = args.username.normalize('NFKC').trim().toLowerCase()
      const member = item.members.find(m => m.username === name && m.role !== 'owner')
      if (!member || (op === 'assign' && member.role !== 'editor'))
        throw Error('请用 inspect 核对已加入的 members，username 只填账号名，不要带角色称谓。')
    }
    if (op === 'cancelInvite') {
      const invite = item.pending.find(i => i.id === args.invitation && i.expires > Date.now())
      if (!invite) throw Error('请先用 inspect 查看工作单的 pending，在 invitation 填入对应受邀人的邀请编号。')
      details.push(invite.username, invite.role)
    }
    if (op === 'invite') {
      pick(['editor', 'viewer'], args.role)
      const name = args.username.normalize('NFKC').trim().toLowerCase()
      if (item.members.some(m => m.username === name)) throw Error('该成员已经加入。请核对工作单的成员和当前负责人。')
      if (item.pending.some(i => i.username === name && i.expires > Date.now())) throw Error('该成员已有待处理的邀请。')
    }
      if (op === 'approve' || op === 'return') {
        if (item.state !== 'review' || !item.delivery) throw Error('未找到待审稿。')
        details.push('第 ' + item.revision + ' 稿', item.delivery)
      }
      if (op === 'submit' || op === 'comment' || op === 'invite')
        details.push('成员可见 · ' + item.members.map(m => m.username).join('、'))
      if (op === 'delete') details.push('删除工作单及成员、交稿和讨论，不可撤销。')
      return send(scope, op, params, details, item)
    })
}

function accepted(mode: 'document' | 'download') {
  const label = mode === 'download' ? '下载验收稿' : '将验收稿转入本公司办公文档'
  return action('协作发起人' + label, 'id version', async (ctx, a) => {
    const scope = accountScope(ctx)
    const item = await order(scope, a.id)
    if (item.state !== 'done' || !item.delivery || item.version !== positive(a.version) || item.role !== 'owner')
      throw Error('请核对发起人身份、验收状态和版本。')
    const verify = async (signal: AbortSignal) => {
      const fresh = await order(scope, a.id, signal)
      if (fresh.role !== 'owner' || fresh.state !== 'done' || fresh.version !== item.version || fresh.delivery !== item.delivery)
        throw Error(invalid)
    }
    if (mode === 'document') return { ...copy(ctx, item.title, item.delivery, '已验收协作单 ' + a.id), verify }
    return scope.confirm([label + ' · ' + item.title, item.delivery], async signal => {
      await verify(signal)
      return download(item.title + '.md', item.delivery)
    }, 'local')
  })
}

const collaboration: BusinessModule = {
  id: 41, name: '多人协作', related: [40],
  scope: '同步站账号间协作单。本机员工用本地摘录协作时使用团队协作目录，不需要同步站。create 需 title、goal 和原文 text 或文件 file。list 查当前账号的工作单和邀请，inspect 用工作单 id 取版本 version。接受或拒绝邀请只用邀请 id，所有修改工作单的操作都必填 id 和最新 version。邀请新成员用 invite，需 username 和 role（editor 或 viewer）。指派已加入的编辑为负责人用 assign，移除用 revoke，两者需 username。评论用 comment，负责人提交手写正文才用 submit，发起人退回用 return，均另传 text。负责人交云端单独摘录用 extract。撤销已发邀请用 cancelInvite，invitation 必须取自 inspect 的 pending 中对应账号的邀请编号。来自云端任务的稿件直接用 submitJob 提交，无需复制正文或另存文档。此时，id 和 version 来自协作单，job 须从云端任务模块 40 的 list 查已完成且 source 同单同版本的任务编号', actions: {
    list: action('按当前账号列工作单与邀请。可按标题筛选，offset 从 0 起，每页 20 项', 'title? offset?', async (ctx, a) => {
      const box = await accountScope(ctx).read<Inbox>({ action: 'collab', op: 'list' })
      const offset = a.offset === '0' || !a.offset ? 0 : positive(a.offset)
      const rows = box.items.filter(i => !a.title || i.title.includes(a.title))
      return { observation: { invitations: box.invitations, total: rows.length, items: rows.slice(offset, offset + 20) } }
    }),
    inspect: action('查协作版本、角色、成员、邀请和稿次。view 可选 material 原料、history 讨论或 draft 指定 revision 稿次，仅给本人看',
      'id view? revision?', async (ctx, { id, view, revision }) => {
        const scope = accountScope(ctx)
        const item = await order(scope, id)
        if (revision && view !== 'draft') throw Error('仅查看交付稿需要稿次。')
        if (!view) return { observation: { ...refOf(item), state: item.state, role: item.role, members: item.members,
          pending: item.pending, revision: item.revision, assignee: item.assignee } }
        const field = pick(['material', 'history', 'draft'] as const, view)
        const number = revision ? positive(revision) : item.revision
        const label = { material: '共享材料', history: '讨论与进度', draft: '第 ' + number + ' 稿' }[field]
        return scope.confirm([item.title + ' v' + item.version, '向本人显示' + label], async signal => {
          const fresh = await order(scope, id, signal)
          if (fresh.version !== item.version || fresh.role !== item.role) throw Error(invalid)
          if (field === 'material') return fresh.goal + '\n' + fresh.text
          if (field === 'history') return fresh.history.map(e =>
            'v' + e.version + ' · ' + e.username + ' · ' + activities[e.op] + ' ' + e.note).join('\n')
          const draft = fresh.drafts.find(d => d.revision === number)
          if (!draft) throw Error('请核对交付稿次。')
          return label + ' · ' + draft.username + '\n' + draft.body
        }, 'read')
      }),
    create: action('发起协作，材料 text 或 file 文件编号或 attachment', 'title goal text? file?', async (ctx, a) => {
      const scope = accountScope(ctx)
      const text = await material(ctx, { body: a.text, file: a.file }, 12000)
      return send(scope, 'create', { title: a.title, goal: a.goal, text }, [a.title, a.goal, text])
    }),
    join: invitation('join'), decline: invitation('decline'), invite: edit('invite', 'username role'),
    cancelInvite: edit('cancelInvite', 'invitation'), revoke: edit('revoke', 'username'), assign: edit('assign', 'username'),
    comment: edit('comment', 'text'), submit: edit('submit', 'text? file?'), approve: edit('approve'), return: edit('return', 'text'),
    delete: edit('delete'),
    extract: action('负责人把当前协作单材料交云端单独摘录，不自动交稿', 'id version delay?', async (ctx, a) => {
      const scope = accountScope(ctx)
      const item = await order(scope, a.id)
      if (item.version !== positive(a.version) || !canDeliver(item, scope.account.username))
        throw Error('请核对当前负责人及版本。')
      return schedule(scope, { id: jobId(), title: item.title, goal: item.goal, text: item.text,
        workspaceRef: refOf(item), delay: Number(a.delay ?? '0') })
    }),
    submitJob: action('交回云端摘录，job 取模块 40 的 list 中 source 同单同版本且已完成的任务 id', 'id version job', async (ctx, a) => {
      const scope = accountScope(ctx)
      const item = await order(scope, a.id)
      const worked = await job(scope, a.job)
      if (!worked.body || worked.status !== 'done' || worked.workspaceRef?.id !== item.id ||
        worked.workspaceRef.version !== item.version || positive(a.version) !== item.version ||
        !canDeliver(item, scope.account.username)) throw Error('资料、版本或负责人不匹配。')
      return send(scope, 'submit', { text: worked.body }, ['协作成员可见 · 来自 ' + worked.id, worked.body], item)
    }),
    document: accepted('document'), download: accepted('download'),
  },
}
export const orgCollaboration = [jobs, collaboration]
