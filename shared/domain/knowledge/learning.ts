import type { Company } from '../office/model'
import { staffRecord, uid } from '../office/journal'
import { profileOf } from '../employees/agent'
import { collect } from '../platform/brief'

export const rules = {
  actions: '列出行动分工',
  risks: '补查待确认风险',
  citations: '附原文行号索引',
} as const
export type RuleKind = keyof typeof rules
export type RuleRef = { id: string; version: number; serial: number; kind: RuleKind; label: string }
export const kinds = Object.keys(rules) as RuleKind[]
export type Origin = {
  type: 'task' | 'project' | 'recap' | 'feedback' | 'sample'
  id: string
  version: number
}
type Revision = { at: number; kinds: RuleKind[]; sources: Origin[] }
export type Track = {
  id: string
  owner: string
  versions: Revision[]
  active: number
  serial: number
}
export type M46Data = { company: string; tracks: Track[] }
const exact = (v: unknown, keys: string[]) =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.keys(v).length === keys.length &&
  keys.every((k) => Object.hasOwn(v, k))
const goodId = (v: unknown) => typeof v === 'string' && /^[A-Za-z0-9]{1,64}$/.test(v)
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0
const goodKinds = (v: RuleKind[]) =>
  Array.isArray(v) &&
  !!v.length &&
  v.length <= kinds.length &&
  v.every(
    (k, i) =>
      typeof k === 'string' &&
      kinds.includes(k) &&
      (i === 0 || kinds.indexOf(k) > kinds.indexOf(v[i - 1])),
  )
function validSource(s: Origin) {
  if (!exact(s, ['type', 'id', 'version']) || !natural(s.version)) return false
  if (s.type === 'sample' || s.type === 'feedback') return s.id === '' && s.version === 0
  return ['task', 'project', 'recap'].includes(s.type) && goodId(s.id) && s.version > 0
}
const validVersion = (r: Revision) =>
  exact(r, ['at', 'kinds', 'sources']) &&
  natural(r.at) &&
  r.at <= 8640000000000000 &&
  goodKinds(r.kinds) &&
  Array.isArray(r.sources) &&
  r.sources.length >= 1 &&
  r.sources.length <= 12 &&
  r.sources.every(validSource)
export function validM46(data: unknown, c: Company): boolean {
  const m = data as M46Data
  if (
    !exact(m, ['company', 'tracks']) ||
    !goodId(m.company) ||
    m.company !== c.id ||
    !Array.isArray(m.tracks) ||
    m.tracks.length > 64
  )
    return false
  const owners = new Set<string>(),
    ids = new Set<string>()
  const tasks = new Map(c.tasks.map((t) => [t.id, t]))
  const projects = new Map(c.projects?.map((p) => [p.id, p]))
  const recaps = new Map(c.m26?.entries.map((entry) => [entry.id, entry]))
  // An older approved revision remains a valid provenance record even when
  // a newer recap or article has superseded it.
  function hasOrigin(ref: Origin, owner: string) {
    if (ref.type === 'sample' || ref.type === 'feedback') return true
    const original = ref.type === 'recap' ? recaps.get(ref.id) : undefined
    if (ref.type === 'recap' && original?.version !== ref.version) return false
    const id = original?.target ?? ref.id
    if ((original?.kind ?? ref.type) === 'task') {
      const t = tasks.get(id)
      return (
        !!t?.work?.body &&
        t.state === 'done' &&
        t.round === ref.version &&
        (!owner || t.owner === owner)
      )
    }
    const p = projects.get(id)
    return (
      !!p?.review?.approvals.some((a) => a.version === ref.version) &&
      (!owner || p.members.lead.id === owner)
    )
  }
  for (const t of m.tracks) {
    if (
      !exact(t, ['id', 'owner', 'versions', 'active', 'serial']) ||
      !goodId(t.id) ||
      ids.has(t.id) ||
      (t.owner !== '' && !goodId(t.owner)) ||
      owners.has(t.owner) ||
      !Array.isArray(t.versions) ||
      !t.versions.length ||
      t.versions.length > 32 ||
      !t.versions.every(validVersion) ||
      !natural(t.active) ||
      t.active > t.versions.length ||
      !natural(t.serial) ||
      t.serial < t.versions.length
    )
      return false
    if (
      t.owner &&
      (!staffRecord(c, t.owner) || (t.active && !c.staff.some((person) => person.id === t.owner)))
    )
      return false
    for (const revision of t.versions) {
      const seen = new Set<string>()
      for (const ref of revision.sources) {
        const key = ref.type + '-' + ref.id
        if (seen.has(key) || !hasOrigin(ref, t.owner)) return false
        seen.add(key)
      }
    }
    ids.add(t.id)
    owners.add(t.owner)
  }
  return true
}
export function activeRules(c: Company, owner?: string): RuleRef[] {
  if (!c.m46 || !validM46(c.m46, c)) return []
  const person = owner ? c.staff.find((s) => s.id === owner) : undefined
  if (owner && !person) return []
  if (person && !eligible(c, person.id)) return []
  const chosen = new Map<RuleKind, RuleRef>()
  for (const scope of owner ? ['', owner] : ['']) {
    const t = c.m46.tracks.find((row) => row.owner === scope)
    if (!t?.active) continue
    for (const kind of t.versions[t.active - 1].kinds)
      chosen.set(kind, { id: t.id, version: t.active, serial: t.serial, kind, label: rules[kind] })
  }
  return kinds.flatMap((k) => chosen.get(k) ?? [])
}

export function eligible(c: Company, owner: string) {
  const person = c.staff.find((s) => s.id === owner)
  if (!person) return false
  const tools = profileOf(person).tools
  return tools.includes('plan_team') && tools.includes('build_brief')
}
export const sample = {
  name: '青禾书店 · 读者分享会（虚构）.md',
  goal: '整理本次活动要点',
  text: '青禾书店决定周日举行读者分享会。\n小林负责周四前提交报名表格。\n场地消防检查尚未确认，存在延期风险。',
}
const example = '上次交付只写了结论。下次列出负责人和期限，补查风险，并且标明原文行号。'
const terms: Record<RuleKind, RegExp> = {
  actions: /行动|排期|时限|期限|截止|待办|分工|负责人|负责|执行人|跟进|action items?/i,
  risks: /风险|隐患|待确认|待核实|阻塞|缺口|不确定|故障|未解决|risks?/i,
  citations: /引用|引文|行号|来源|出处|证据|原文|第\s*\d+\s*行|citations?/i,
}
type Signal = {
  origin: Origin
  kind: RuleKind
  title: string
  reason: string
  excerpt: string
  at: number
  target?: { type: 'task' | 'project'; id: string }
}
const signalKey = (s: Signal) => [s.origin.type, s.origin.id, s.origin.version, s.kind].join('-')
export type Evidence = Signal & { key: string }
function positive(text: string, k: RuleKind) {
  const lines = text.split(/[\n。！？；;，,]/)
  for (const line of lines) {
    const at = line.search(terms[k])
    if (
      at < 0 ||
      /不要|不必|无需|不用|取消|忽略|跳过|删除|去掉|禁止|不需要/.test(line.slice(0, at))
    )
      continue
    return line.slice(Math.max(0, at - 36), at + 68).trim()
  }
  return ''
}

// Only the displayed evidence stays in page memory. Rules store a bounded set
// of source references. A feedback phrase is never copied to a prompt.
export function evidence(c: Company, owner: string, feedback = '', demo = false) {
  if (owner && !eligible(c, owner)) return []
  const entries: Evidence[] = []
  function add(s: Signal) {
    entries.push({ ...s, key: signalKey(s) })
  }
  function fromText(
    origin: Origin,
    title: string,
    reason: string,
    text: string,
    at: number,
    target?: Signal['target'],
  ) {
    for (const kind of kinds) {
      const excerpt = positive(text, kind)
      if (excerpt) add({ origin, title, reason, kind, excerpt, at, target })
    }
  }
  const tasks = new Map(c.tasks.map((t) => [t.id, t]))
  const projects = new Map(c.projects?.map((p) => [p.id, p]))
  const allowed = (key: string) => !owner || key === owner
  const seen = new Set<string>()
  for (const row of c.m26?.entries ?? []) {
    if (seen.has(row.kind + row.target)) continue
    seen.add(row.kind + row.target)
    if (row.kind === 'task') {
      const t = tasks.get(row.target)
      if (!t?.work?.body || t.state !== 'done' || t.round !== row.version || !allowed(t.owner))
        continue
    } else {
      const p = projects.get(row.target)
      if (
        !p?.review?.approvals.some((a) => a.version === row.version) ||
        !allowed(p.members.lead.id)
      )
        continue
    }
    fromText(
      { type: 'recap', id: row.id, version: row.version },
      row.name,
      '已验收复盘',
      [row.note, ...row.steps].join('\n'),
      row.at,
      { type: row.kind, id: row.target },
    )
  }
  for (const t of tasks.values()) {
    const w = t.work
    if (t.state !== 'done' || !w?.body || !allowed(t.owner)) continue
    const origin: Origin = { type: 'task', id: t.id, version: t.round }
    for (const kind of kinds) {
      const requested = positive(w.prompt, kind)
      const delivered = positive(w.body, kind)
      if (!requested && !delivered) continue
      add({
        origin,
        kind,
        title: t.title,
        reason: requested ? '已验收任务要求' : '已验收稿件',
        excerpt: requested || delivered,
        at: w.finished ?? t.created,
        target: { type: 'task', id: t.id },
      })
    }
  }
  for (const p of projects.values()) {
    if (!p.review || !allowed(p.members.lead.id)) continue
    const a = p.review.approvals.at(-1)
    if (!a) continue
    const version = p.review.versions[a.version - 1]
    if (!version?.feedback?.note) continue
    fromText(
      { type: 'project', id: p.id, version: a.version },
      p.title,
      '已验收版本批注',
      version.feedback.note,
      a.at,
      { type: 'project', id: p.id },
    )
  }
  if (demo)
    fromText({ type: 'sample', id: '', version: 0 }, '虚构反馈 · 春季活动复盘', '演练', example, 0)
  if (typeof feedback === 'string' && feedback.length <= 500)
    fromText({ type: 'feedback', id: '', version: 0 }, '本次填写的意见', '手写反馈', feedback, 0)
  return entries.sort((a, b) => Number(!!a.target) - Number(!!b.target) || b.at - a.at)
}

// Fixed, independently labelled examples. Evaluate extractable obligations on
// held-out text rather than claiming model improvements from simulated scores.
const cases = [
  { ...sample, actions: 2, risks: 3 },
  {
    name: '花店 · 周末市集（虚构）.md',
    goal: '提炼市集要点',
    text: '阿梨负责在周二前联系供货商。\n到货时间尚未确认。\n展位位于东门。',
    actions: 1,
    risks: 2,
  },
]
export function evaluate(selected: RuleKind[]) {
  const rows = cases.flatMap((entry) => {
    const parts = collect(entry.goal, { id: 'fixture', name: entry.name, text: entry.text }, true)
    const lines = entry.text.split('\n')
    return kinds.map((kind) => {
      const selectedParts = [
        ...parts.facts,
        ...(selected.includes('actions') ? parts.actions : []),
        ...(selected.includes('risks') ? parts.risks : []),
      ]
      const citation = kind === 'citations'
      const checked = citation ? selectedParts : parts[kind].filter((s) => s.line === entry[kind])
      const pass =
        selected.includes(kind) &&
        checked.length > 0 &&
        checked.every((x) => lines[x.line - 1] === x.value)
      const detail = pass
        ? citation
          ? '索引 · ' +
            checked
              .map((x) => x.line)
              .sort()
              .join('、') +
            ' 行'
          : '第 ' + checked[0].line + ' 行 · ' + checked[0].value
        : '未覆盖'
      return { name: entry.name, kind, pass, detail }
    })
  })
  return { rows, score: rows.filter((row) => row.pass).length, total: rows.length }
}

export type Draft = {
  company: string
  owner: string
  keys: string[]
  feedback: string
  demo: boolean
}
export type Preview = {
  company: string
  owner: string
  version: number
  before: RuleKind[]
  after: RuleKind[]
  signals: Evidence[]
  serial: number
  track: string
  parent: string
}
export const track = (c: Company, owner: string) => c.m46?.tracks.find((r) => r.owner === owner)
function check(condition: unknown, msg: string): asserts condition {
  if (!condition) throw Error(msg)
}
function guard(c: Company, company: string) {
  check(c.id === company && (!c.m46 || validM46(c.m46, c)), '公司或版本记录已变更，请重新进入。')
}
function proposal(c: Company, d: Draft): Preview {
  guard(c, d.company)
  check(d.owner === '' || eligible(c, d.owner), '请选择在职且有分工与摘录权限的负责人。')
  check(
    typeof d.feedback === 'string' && d.feedback.length <= 500 && typeof d.demo === 'boolean',
    '反馈最多 500 字。',
  )
  check(
    Array.isArray(d.keys) &&
      d.keys.length > 0 &&
      d.keys.length <= 12 &&
      new Set(d.keys).size === d.keys.length,
    '请选择 1 至 12 条不重复的依据。',
  )
  const prev = track(c, d.owner)
  check(
    (prev?.versions.length ?? 0) < 32 && (prev || !c.m46 || c.m46.tracks.length < 64),
    '已达版本上限，可先停用并删除过期记录。',
  )
  const refs = new Map(evidence(c, d.owner, d.feedback, d.demo).map((row) => [row.key, row]))
  const signals = d.keys.map((key) => {
    const s = refs.get(key)
    check(s, '依据已发生变化，请重新选取。')
    return s
  })
  const after = kinds.filter((k) => signals.some((s) => s.kind === k))
  const before = prev?.active ? [...prev.versions[prev.active - 1].kinds] : []
  check(before.join() !== after.join(), '与当前启用的规则相同，无需重复发布。')
  const parent = d.owner ? track(c, '') : undefined
  return {
    company: c.id,
    owner: d.owner,
    version: (prev?.versions.length ?? 0) + 1,
    before,
    after,
    signals,
    serial: prev?.serial ?? 0,
    track: prev?.id ?? '',
    parent: parent ? parent.id + '-' + parent.serial : '',
  }
}

// Page-local and single-use. Confirming a changed record must never silently
// update a different scope or train on newer content than the CEO reviewed.
const previews = new WeakMap<Preview, { draft: Draft; stamp: string }>()
export function preview(c: Company, draft: Draft) {
  const value = proposal(c, draft)
  previews.set(value, { draft: structuredClone(draft), stamp: JSON.stringify(value) })
  return value
}
function save(c: Company, next: Track) {
  const tracks = [next, ...(c.m46?.tracks ?? []).filter((t) => t.owner !== next.owner)]
  const data = { company: c.id, tracks }
  check(validM46(data, c), '无法保存规则，请核对版本或清理历史。')
  c.m46 = data
}
export function activate(c: Company, p: Preview, confirmed: boolean, now = Date.now()) {
  check(confirmed === true, '请先确认适用范围和规则。')
  const frozen = previews.get(p)
  previews.delete(p)
  check(
    frozen &&
      frozen.stamp === JSON.stringify(p) &&
      frozen.stamp === JSON.stringify(proposal(c, frozen.draft)),
    '预演或来源已经变化，请重新预演。',
  )
  const prev = track(c, p.owner)
  const sources = Array.from(
    new Map(p.signals.map((s) => [s.origin.type + s.origin.id, { ...s.origin }])).values(),
  )
  const revision = { at: now, kinds: [...p.after], sources }
  save(c, {
    id: prev?.id ?? uid(),
    owner: p.owner,
    active: p.version,
    serial: p.serial + 1,
    versions: [...(prev?.versions ?? []), revision],
  })
}
export function switchVersion(
  c: Company,
  company: string,
  row: Track,
  version: number,
  confirmed: boolean,
) {
  guard(c, company)
  const live = track(c, row.owner)
  check(
    confirmed === true &&
      live &&
      live.id === row.id &&
      live.serial === row.serial &&
      JSON.stringify(live) === JSON.stringify(row),
    '请重新核对版本并确认操作。',
  )
  check(
    natural(version) && version <= live.versions.length && version !== live.active,
    '请选择其他有效版本。',
  )
  check(!version || !live.owner || eligible(c, live.owner), '离岗或无权限的负责人不能重新启用。')
  save(c, { ...live, active: version, serial: live.serial + 1 })
}
export function forget(c: Company, company: string, row: Track, confirmed: boolean) {
  guard(c, company)
  const live = track(c, row.owner)
  check(
    confirmed === true &&
      live &&
      live.active === 0 &&
      live.id === row.id &&
      live.serial === row.serial,
    '请先停用，再确认删除。',
  )
  c.m46 = { company: c.id, tracks: c.m46!.tracks.filter((t) => t.id !== live.id) }
}
