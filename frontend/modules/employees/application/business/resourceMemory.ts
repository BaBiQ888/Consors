import {
  canReadMemory, dismiss, expired, memoryMaterial, recall, remember, retire, suggestions,
} from '../../../../../shared/domain/knowledge/memory'
import {
  activate, evaluate, evidence, forget, preview, rules, switchVersion, track,
} from '../../../../../shared/domain/knowledge/learning'
import { action, change, type BusinessContext, type BusinessModule } from './contracts'
import { byName } from '../companyTools'
import { copy, page, show, split, type Fields } from './resourceSupport'

function save(ctx: BusinessContext, a: Fields) {
  const { c, draft } = ctx
  const owner = byName(c, a.owner).id
  const scope = a.scope
  if (scope !== 'company' && scope !== 'personal') throw Error('请明确个人或全公司记忆。')
  if (!/^(0|30|90|365)$/.test(a.days)) throw Error('请核对有效天数。')
  const source = a.candidate ? suggestion(ctx, a) : undefined
  const title = a.title ?? source?.title
  const text = a.body ?? source?.text
  if (!title || !text) throw Error('需要标题与正文。')
  const id = remember(c, { company: c.id, owner, title, text, scope,
    days: Number(a.days), confirmed: true }, source ?? a.id)
  return change(draft, (a.id ? '修订' : '保存') + '长期记忆 · ' + a.owner, [
    scope === 'personal' ? '仅限本人' : '全公司可读', a.days === '0' ? '长期有效' : a.days + ' 天',
    source ? JSON.stringify(source.source) : (a.id ?? '新建'), title, text,
  ], { staged: true, id }, source ? 'approval' : 'local')
}
function suggestion({ c }: BusinessContext, a: Fields) {
  const row = suggestions(c, byName(c, a.owner).id, a.recap)
    .find(r => key(r.source) === a.candidate)
  if (!row) throw Error('未找到当前员工的有效候选。')
  return row
}
function key(o: { kind: string; id: string; version: number; line: number }) {
  return [o.kind, o.id, o.version, o.line].join('-')
}
const scopeHint = 'scope 选 personal 本人或 company 全公司。days 有效天数选 30、90、365、0（长期）。'

export const memories: BusinessModule = {
  id: 34, name: '长期记忆',
  scope: '员工长期记忆。按标题停用记忆时，用 search 查 owner 名下的 query 取得 id，retire 需 owner、id 和 mode=disable。所有操作的 owner 填员工姓名。save 新建或修订，title 标题、body 正文、scope 为 company 全公司或 personal 个人，days 为有效天数。search 检索有效记忆，命中项含 id、共享标题和可见范围。只检索时返回匹配清单。用户要求看全文才用 read，正文仅向本人展示。extract 按 ids 摘录共享记忆。ledger 查台账。candidates 只列已验收工作候选，不写入。只有明确要求采纳或忽略才分别用 accept 或 ignore，均需 owner 和完整 candidate 编号。accept 另填 scope 和 days，默认沿用原摘句和标题，只有要求改写时才填 body 或 title。ignore 无须有效期和范围',
  actions: {
    search: action('按员工权限检索有效记忆，个人标题与正文不回传助手。','owner query? offset?', ({ c }, a) => {
      const who = byName(c, a.owner).id
      const rows = recall(c, who, a.query).map(({ id, title, scope, expires, owner }) =>
        ({ id, title: scope === 'company' ? title : undefined, scope, expires, mine: owner === who }))
      return page(rows, a.offset)
    }),
    ledger: action('核对本人条目，包括已停用和到期，不返回原文。','owner offset?', ({ c }, a) => {
      const owner = byName(c, a.owner).id
      if (!canReadMemory(c, owner)) throw Error('缺少原文核查权限。')
      return page((c.m34?.entries ?? []).filter(row => row.owner === owner)
        .map(row => ({ id: row.id, scope: row.scope, disabled: row.disabled, expired: expired(row, Date.now()) })), a.offset)
    }),
    read: action('仅在本人确认后展示选定员工可读的记忆。','owner id', ({ c }, a) => {
      const row = recall(c, byName(c, a.owner).id).find(r => r.id === a.id)
      if (!row) throw Error('该员工不可读取此条记忆。')
      const result = show('查看长期记忆 · ' + a.owner + ' · ' + a.id, row.title + '\n' + row.text)
      return { ...result, execute: async signal => {
        if (expired(row, Date.now())) throw Error('该记忆已过期。')
        return result.execute!(signal)
      } }
    }),
    candidates: action('从员工已验收任务与复盘提取候选，可限定 recap 复盘编号。仅要候选时返回清单即可，不采纳或忽略。','owner recap?', ({ c }, a) => ({
      observation: suggestions(c, byName(c, a.owner).id, a.recap)
        .map(r => ({ candidate: key(r.source), title: r.title })),
    })),
    accept: action('按候选编号采纳，原文仅核准时展示。' + scopeHint, 'owner candidate scope days recap? title? body?', save),
    ignore: action('忽略候选，不保留原文。','owner candidate recap?', (ctx, a) => {
      const row = suggestion(ctx, a)
      dismiss(ctx.c, row)
      // Hides a suggestion; the accepted work it came from is untouched.
      return change(ctx.draft, '忽略记忆候选 · ' + a.owner, [a.candidate, row.title, row.text], undefined, 'delete')
    }),
    save: action('写入长期记忆，提供 id 则修订并替换旧编号。' + scopeHint,'owner title body scope days id?', save),
    retire: action('mode 为 disable 停用或 forget 遗忘。','owner id mode', ({ c, draft }, a) => {
      if (a.mode !== 'forget' && a.mode !== 'disable') throw Error('请选择停用或遗忘。')
      const owner = byName(c, a.owner).id
      const row = c.m34?.entries.find(r => r.owner === owner && r.id === a.id)
      if (!row) throw Error('未找到本人记忆。')
      retire(c, c.id, owner, a.id, a.mode)
      return change(draft, (a.mode === 'forget' ? '遗忘' : '停用') + '记忆 · ' + a.owner, [a.id, row.title], undefined,
        a.mode === 'forget' ? 'delete' : 'local')
    }),
    extract: action('选择至多五条共享记忆生成独立文档，ids 逗号分隔。不能转交个人记忆。','owner ids title', (ctx, a) => {
      const owner = byName(ctx.c, a.owner).id
      const ids = split(a.ids)
      const { text } = memoryMaterial(ctx.c, owner, ids)
      return { ...copy(ctx, a.title, text, '共享记忆摘录'), verify: async () => {
        if (memoryMaterial(ctx.c, owner, ids).text !== text) throw Error('记忆已变更。')
      } }
    }),
  },
}

const scope = (ctx: BusinessContext, a: Fields) => a.owner ? byName(ctx.c, a.owner).id : ''
function proposal(ctx: BusinessContext, a: Fields) {
  return preview(ctx.c, { owner: scope(ctx, a), company: ctx.c.id, feedback: a.feedback ?? '',
    keys: split(a.keys), demo: false })
}
export const learning: BusinessModule = {
  id: 46, name: '技能进化',
  scope: '分工规则和用户反馈。evidence 直接用 feedback 原文提取候选，返回的 items 含依据 key。compare 仅用样例比较，publish 才发布，都用相同 feedback 和所选 keys。全公司不传 owner。versions 查历史和生效版，switch 传 version，0 为停用。forget 永久删除停用的规则历史，全公司清理无参数，不传 version',
  actions: {
    versions: action('查看分工规则历史，未指定 owner 为全公司。', 'owner?', (ctx, a) => {
      const row = track(ctx.c, scope(ctx, a))
      return { observation: { active: row?.active ?? 0, versions: row?.versions.map((v,i) =>
        ({ version: i+1, kinds: v.kinds, at: v.at })) ?? [] } }
    }),
    evidence: action('提取候选分工规则和依据。用户的手写意见传 feedback，无须已有工作单。未指定 owner 为全公司。', 'owner? feedback? offset?', (ctx, a) => {
      const rows = evidence(ctx.c, scope(ctx, a), a.feedback)
        .map(({ key, kind, reason }) => ({ key, kind, rule: rules[kind], reason }))
      const { observation } = page(rows, a.offset)
      return { observation: { ...observation, scope: a.owner ?? '全公司', published: false,
        complete: observation.nextOffset === undefined } }
    }),
    compare: action('用固定样例预演规则，keys 用逗号分隔。沿用取证时的 owner 和 feedback。','keys owner? feedback?', (ctx, a) => {
      const p = proposal(ctx, a)
      return { observation: { scope: a.owner ?? '全公司', version: p.version, fixture: true,
        before: p.before, after: p.after, previousScore: evaluate(p.before).score, nextScore: evaluate(p.after).score } }
    }),
    publish: action('发布已选依据对应规则，keys 用逗号分隔。沿用取证时的 owner 和 feedback。不填 owner 对全公司生效。','keys owner? feedback?', (ctx, a) => {
      const p = proposal(ctx, a)
      activate(ctx.c, p, true)
      // Rule versions are kept and can be switched back.
      return change(ctx.draft, '发布规则 V' + p.version + ' · ' + (a.owner ?? '全公司'),
        [p.after.map(k => rules[k]).join('、'), ...p.signals.map(s => s.reason + ' · ' + s.excerpt)], undefined, 'local')
    }),
    switch: action('指定版本切换，version=0 停用。不填 owner 对全公司生效。','version owner?', (ctx, a) => {
      const row = track(ctx.c, scope(ctx, a))
      if (!row || !/^\d+$/.test(a.version)) throw Error('请核对当前规则与目标版本。')
      const v = Number(a.version)
      switchVersion(ctx.c, ctx.c.id, row, v, true)
      return change(ctx.draft, '切换规则 · ' + (a.owner ?? '全公司'), [v ? 'V' + v + ' · ' +
        row.versions[v-1].kinds.map(k => rules[k]).join('、') : '停用'], undefined, 'local')
    }),
    forget: action('永久删除已停用的规则记录。不填 owner 对全公司生效。','owner?', (ctx, a) => {
      const row = track(ctx.c, scope(ctx, a))
      if (!row) throw Error('没有该范围的规则记录。')
      forget(ctx.c, ctx.c.id, row, true)
      return change(ctx.draft, '删除规则记录 · ' + (a.owner ?? '全公司'), [row.id, row.versions.length + ' 版'], undefined, 'delete')
    }),
  },
}
