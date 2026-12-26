import { action, type BusinessContext } from './contracts'
import { deviceClient } from '../../../platform/application/deviceWork'
import { currentSession } from '../../../platform/application/cloud'
import { approval, pick } from './orgSupport'

function device(ctx: BusinessContext) {
  const account = currentSession()
  if (!account) throw Error('请先登录同步站。')
  const client = (signal: AbortSignal) => {
    if (currentSession() !== account || !ctx.ports.current()) throw Error('账号或当前公司已变更。')
    return deviceClient(ctx.c.id, account.session, AbortSignal.any([signal, AbortSignal.timeout(15000)]))
  }
  async function locate(id: string) {
    const links = (await client(ctx.signal).list()).items.filter(row => row.id === id && row.expires > Date.now())
    if (links.length !== 1) throw Error('交接单不存在或同名，请重新核对。')
    return links[0]
  }
  return { account, client, locate }
}

function cardAction(op: 'view' | 'evidence' | 'approve') {
  const labels = { view: '查看交接单进度及结果', evidence: '给交接单补料', approve: '处理交接单本次工具调用，decision 为 allow 或 deny' }
  return action(labels[op], op === 'view' ? 'id' : op === 'evidence' ? 'id text' : 'id decision',
    async (ctx, a) => {
      const { account, client, locate } = device(ctx)
      const { handle } = await locate(a.id)
      const card = await client(ctx.signal).card(handle)
      if ('unchanged' in card || !card.revision) throw Error('交接单读取未确认。')
      const { approval: pending, revision, wait } = card
      const preview = [account.username + ' · ' + a.id, card.owner + ' · ' + card.goal, card.step]
      if (op === 'view') return approval([...preview, labels.view], async signal => {
        const latest = await client(signal).card(handle)
        if ('unchanged' in latest || latest.revision !== revision) throw Error('工单已更新，请再次查询。')
        return [latest.label, latest.progress, latest.reason, latest.next, latest.result].filter(Boolean).join('\n')
      }, 'read')
      if (op === 'evidence') {
        if (!wait || wait.expires <= Date.now() || a.text.length > 1200) throw Error('请核对等待项及补料长度。')
        // Goes through the sync station; the text comes from the assistant's arguments.
        return approval([...preview, wait.reason, '提交补料', a.text], async signal => {
          const result = await client(signal).evidence({ handle, revision, reason: wait.reason, text: a.text })
          check(result, 'accepted')
          return '已提交补料 · ' + a.id
        }, 'external')
      }
      const allow = pick(['allow', 'deny'], a.decision) === 'allow'
      if (!pending?.id || !pending.name || !pending.args || (allow && (!pending.destination || pending.error)))
        throw Error('请核对等待审批的调用与目标。')
      const label = (allow ? '批准' : '拒绝') + '本次调用 · ' + pending.owner + ' · ' + pending.name
      // Allowing releases the held call to its destination; denying is the owner's
      // approval decision. Both go through the sync station.
      return approval([...preview, label, JSON.stringify(pending.destination ?? pending.error ?? ''), JSON.stringify(pending.args)],
        async signal => {
          const result = await client(signal).confirm(handle, revision, pending.id, allow)
          check(result, 'accepted')
          return label + ' · ' + a.id
        }, allow ? 'external' : 'authority')
    })
}

function check(result: unknown, field: string) {
  if (!result || typeof result !== 'object' || Object.getOwnPropertyDescriptor(result, field)?.value !== true)
    throw Error('交接回执不明，请先核对原单。')
}

export const devices = {
  handoffs: action('列出本机可交接工单编号与当前账号交接期限，不返回临时凭据或正文', '', async ctx => {
    const api = device(ctx).client(ctx.signal)
    const links = (await api.list()).items.map(({ id, expires }) => ({ id, expires }))
    const candidates = (await api.sources()).map(({ id, owner }) => ({ id, owner }))
    return { observation: { links, candidates } }
  }),
  share: action('将本机指定工作单授权给当前账号所有已登录设备，最多 12 小时', 'id', async (ctx, { id }) => {
    const { account, client } = device(ctx)
    const source = (await client(ctx.signal).sources()).find(row => row.id === id)
    if (!source) throw Error('原单不可交接。')
    return approval(['向 ' + account.username + ' 所有登录设备分享原单 · ' + id, source.owner, source.goal,
      '开放目标、进展、结果、补料与工具审批，最长 12 小时。'], async signal => {
      const api = client(signal)
      await api.share(source)
      if (!(await api.list()).items.some(row => row.id === id)) throw Error('交接回执不明，请核对原单。')
      return '已分享交接单 · ' + id
    }, 'external')
  }),
  unshare: action('撤销交接，不停止原单', 'id', async (ctx, { id }) => {
    const { account, client, locate } = device(ctx)
    const { handle } = await locate(id)
    return approval(['撤销交接 · ' + account.username + ' · ' + id], async signal => {
      check(await client(signal).revoke(handle), 'revoked')
      return '已撤销交接 · ' + id
    }, 'local')
  }),
  handoff: cardAction('view'), evidence: cardAction('evidence'), approve: cardAction('approve'),
}
