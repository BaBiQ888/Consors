import { action, change, type BusinessContext, type BusinessModule } from './contracts'
import { remember } from '../../../../../shared/domain/knowledge/library'
import { copy, material } from './resourceSupport'
import { byName } from '../companyTools'
import { approval, currentWorkspace } from './orgSupport'
import { positive, saveText } from './projectSupport'
import { exchangeWith } from '../../../organization/application/expansion'
import type { Effect } from '../../../../../shared/application/autonomy'
import { uid, type Company } from '../../../../../shared/domain/office/model'
import {
  postRequest, quote, sign, closeRequest, grantSource, revokeSource, preview, deliver, review, contractText, phase, type Order,
} from '../../../../../shared/domain/collaboration/partnerships'

function find(c: Company, id: string) {
  const row = c.m23?.orders.find(o => o.id === id)
  if (!row) throw Error('请指定当前公司的合同编号。')
  return row
}

type Operation = (self: Company, partner: Company, order: Order) => void
// Every contract step writes both this company and the partner company.
// effect is fixed by each caller; leaving it out means the owner is asked.
function contract(ctx: BusinessContext, id: string, label: string, details: string[], run: Operation, effect?: Effect) {
  const { c, ports } = ctx
  const order = find(c, id)
  const workspace = currentWorkspace(ports, c.id)
  const other = order.client === c.id ? order.provider : order.client
  const partner = workspace.current().companies.find(company => company.id === other)
  if (!partner) throw Error('当前合作方不可用。')
  const current = () => {
    const state = currentWorkspace(ports, c.id).current()
    if (!state.companies.some(p => p.id === other && p.name === partner.name) ||
      JSON.stringify(find(ports.read(), id)) !== JSON.stringify(order))
      throw Error('合作方或合同已变化，未执行。')
    return state
  }
  const output = (a: Company, b: Company) => run(a, b, find(a, id))
  // Validate on an isolated pair. Recreate from current state on confirmation,
  // so neither company loses unrelated changes while the dialog is open.
  exchangeWith(current(), c.id, other, output)
  return approval([label + ' · ' + order.title + ' · ' + id, c.name + ' 与 ' + partner.name, order.brief,
    ...(order.offer ? ['报价 USD ' + (order.offer.cents / 100).toFixed(2) + ' · ' + order.offer.due] : []),
    ...details], async () => {
    const next = exchangeWith(current(), c.id, other, output)
    workspace.save(next)
    if (JSON.stringify(find(ports.read(), id)) !== JSON.stringify(find(next.companies.find(p => p.id === c.id)!, id)))
      throw Error('双边写入未确认，请核对原合同。')
    return label + ' · ' + id
  }, effect)
}

export const partnerships: BusinessModule = {
  id: 23, name: '公司间协作',
  scope: '在已有的本机公司之间发布需求、报价、签约与交付。向现有合作方发布需求用 post，需 partner 公司名、title 和 brief。list 仅可按 title 查合同 id，后续操作都需 id。承接方报价用 amount 美元和 due。委托方 grant 需资料 name、text 或 file、minutes。承接方临时摘录用 extract，按授权摘录并交稿用 deliverExtract，两者 name 都是本公司员工姓名，无需派工。交稿用新稿次 version，自撰稿用 body。委托方 review 需 version 和 decision（accept 或 revise），退回另给 note。已验收的最新稿转存用 transfer，id 是合同编号，version 取已验收稿次 revisions，target=document 转办公稿，download 只下载稿件，knowledge 入库另填 reader。整份合同含历次交稿和意见用 download，只传合同 id',
  actions: {
    list: action('查询本公司合同摘要，可按标题筛选，不读对方公司和稿件正文', 'title?', ({ c }, { title }) => ({
      observation: (c.m23?.orders ?? []).filter(o => !title || o.title.includes(title)).map(o => ({
        id: o.id, title: o.title, role: o.client === c.id ? '委托方' : '承接方', phase: phase(o),
        offer: o.offer, revisions: o.versions.length, expires: o.permission?.end,
      })),
    })),
    post: action('向同一本机存档中指定名称的合作方发布需求，报价不触发支付', 'partner title brief', ({ c, ports }, a) => {
      const workspace = currentWorkspace(ports, c.id)
      const locate = () => {
        const rows = currentWorkspace(ports, c.id).current().companies.filter(row => row.name === a.partner && row.id !== c.id)
        if (rows.length !== 1) throw Error('请明确合作公司名。可先通过行业模板创建。')
        return rows[0].id
      }
      const partner = locate()
      const id = uid()
      const send = (client: Company, provider: Company) => postRequest(client, provider,
        { title: a.title, brief: a.brief }, Date.now(), id)
      exchangeWith(workspace.current(), c.id, partner, send)
      return approval(['发送本机协作需求 · ' + c.name + ' → ' + a.partner, a.title, a.brief], async () => {
        if (locate() !== partner) throw Error('合作公司已变化。')
        workspace.save(exchangeWith(workspace.current(), c.id, partner, send))
        find(ports.read(), id)
        return '已发送协作需求 · ' + id
      }, 'external')
    }),
    quote: action('承接方报美元价格和交期', 'id amount due', (ctx, a) =>
      contract(ctx, a.id, '提交报价', ['USD ' + a.amount, a.due],
        (self, peer) => quote(self, peer, a.id, { amount: a.amount, due: a.due }), 'external')),
    sign: action('委托方签约，不触发付款', 'id', (ctx, { id }) =>
      contract(ctx, id, '签约', ['本机合同，不触发付款'], (self, peer) => sign(self, peer, id), 'external')),
    close: action('撤回或拒绝未签约的需求', 'id', (ctx, { id }) =>
      contract(ctx, id, '结束需求', [], (self, peer) => closeRequest(self, peer, id), 'delete')),
    grant: action('临时授权原文，text 或 file 文件编号或 attachment，minutes 最多 10080 分钟', 'id name text? file? minutes', async (ctx, a) => {
      const text = await material(ctx, { body: a.text, file: a.file }, 12000)
      return contract(ctx, a.id, '授予临时摘录权', [a.name, a.minutes + ' 分钟', text], (self, peer) =>
        grantSource(self, peer, a.id, { name: a.name, text, minutes: positive(a.minutes, 10080) }), 'authority')
    }),
    revoke: action('撤销合同当前资料授权', 'id', (ctx, { id }) =>
      contract(ctx, id, '撤销资料授权', [], (self, peer, o) => revokeSource(self, peer, id, o.permission?.id ?? ''), 'local')),
    extract: action('承接方按员工授权临时摘录，结果仅向本人返回', 'id name', (ctx, { id, name }) => {
      const owner = byName(ctx.c, name).id
      let result = ''
      // No effect: reads the partner's granted text but also writes the partner company. The owner is asked.
      const planned = contract(ctx, id, name + ' 本次摘录', [], (self, peer, o) => {
        result = preview(self, peer, id, owner, o.permission?.id ?? '')
      })
      return { ...planned, execute: async (signal: AbortSignal) => (await planned.execute!(signal)) + '\n' + result }
    }),
    deliver: action('承接方提交自撰稿，version 为新稿次，body 或 file 文件编号或 attachment', 'id version body? file?', async (ctx, a) => {
      const body = await material(ctx, a, 8000)
      return contract(ctx, a.id, '提交第 ' + a.version + ' 稿', [body], (self, peer) =>
        deliver(self, peer, a.id, positive(a.version), { mode: 'manual', body }), 'external')
    }),
    deliverExtract: action('按有效授权重新摘录并交稿，可补充说明', 'id version name note?', (ctx, a) => {
      const worker = byName(ctx.c, a.name).id
      const details = [a.name]
      const result = contract(ctx, a.id, '提交摘录第 ' + a.version + ' 稿', details, (self, peer, o) => {
        deliver(self, peer, a.id, positive(a.version),
          { mode: 'extract', worker, grant: o.permission?.id ?? '', note: a.note ?? '' })
        const body = find(self, a.id).versions.at(-1)!.body
        if (details.length === 1) details.push(body)
        else if (body !== details[1]) throw Error('摘录内容已变化，请重新确认。')
      }, 'external')
      return result
    }),
    review: action('委托方验收 accept 或退回 revise，退回必须提供 note', 'id version decision note?', (ctx, a) => {
      const accept = a.decision === 'accept'
      if (accept ? !!a.note : a.decision !== 'revise' || !a.note) throw Error('请核对决定和退回意见。')
      return contract(ctx, a.id, (accept ? '验收' : '退回') + '第 ' + a.version + ' 稿',
        [find(ctx.c, a.id).versions.at(-1)?.body ?? '', a.note ?? '结束授权'], (self, peer) => review(self, peer,
          a.id, positive(a.version), accept ? { kind: 'accept' } : { kind: 'revise', note: a.note }), 'external')
    }),
    transfer: action('转存合同已验收的最新交稿，version 取合同 revisions。target 为 download 下载、document 办公文档或 knowledge 知识。知识须指定 reader 员工名',
      'id version target reader?', (ctx, a) => {
        const row = find(ctx.c, a.id)
        const current = row.versions.at(-1)
        if (!row.accepted || !current || row.versions.length !== positive(a.version)) throw Error('请核对已验收的最新稿。')
        if (a.target === 'knowledge') {
          const employee = byName(ctx.c, a.reader)
          const id = remember(ctx.c, { name: row.title, text: current.body, origin: '工作台',
            audience: { kind: 'employee', id: employee.id } })
          return change(ctx.draft, '已验收合同稿转为知识 · ' + row.title, ['仅读者 · ' + employee.name, current.body],
            { staged: true, id }, 'local')
        }
        if (a.reader) throw Error('仅知识入库支持指定读者。')
        if (a.target === 'document') return copy(ctx, row.title, current.body, '合同 ' + row.id + ' v' + a.version)
        if (a.target === 'download') return saveText(row.title + '.md', current.body, ['已验收稿 · ' + a.id + ' v' + a.version])
        throw Error('请指定下载、办公文档或知识库。')
      }),
    download: action('下载本机合同、历次交稿和意见', 'id', ({ c, ports }, { id }) => {
      const row = find(c, id)
      const names = (id: string) => currentWorkspace(ports, c.id).current().companies.find(x => x.id === id)?.name ?? '未找到'
      return saveText('协作合同-' + id + '.md', contractText(row, names(row.client), names(row.provider)),
        [row.title + ' · ' + row.versions.length + ' 份交稿，含正文'])
    }),
  },
}
