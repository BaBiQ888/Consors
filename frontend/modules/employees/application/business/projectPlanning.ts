import type { Company } from '../../../../../shared/domain/office/model'
import { activeProject, approved, editProject, latest, record, savePlan, validatePlan,
  type DeliveryProject, type Plan, type Step } from '../../../../../shared/domain/projects/deliveryProject'
import { compareLines } from '../../../../../shared/domain/projects/diff'
import { draftSchedulePlan, scheduleLocked, parseScheduleTime, scheduleSteps, staffScheduleStatus } from '../../../projects/application/scheduling'
import { previewExecution, retryExecution, runExecution } from '../../../projects/application/execution'
import { approveStep, approvalBlockers, approvalEvidence, approvalImpact, returnStep, reviseStep } from '../../../projects/application/approval'
import { maxPackageSize, packProject, verifyPackage } from '../../../projects/application/packaging'
import { playbackCause, replayProject, playbackReport } from '../../../quality/application/playback'
import { trace } from '../../../quality/application/trace'
import { byName } from '../companyTools'
import { action, change, type BusinessModule } from './contracts'
import { material, show } from './resourceSupport'
import { download, flag, json, list, object, positive, saveText, text } from './projectSupport'

function find(c: Company, id: string) {
  const p = c.portfolio?.projects.find(x => x.id === id)
  if (!p) throw Error('请从本公司的交付排期中选择项目编号。')
  return p
}
function active(c: Company, id: string) {
  const p = find(c, id)
  if (activeProject(c)?.id !== id) throw Error('请先选中本项目。')
  return p
}
function concurrency(raw = '3') {
  if (raw === '1') return 1
  if (raw === '2') return 2
  if (raw === '3') return 3
  throw Error('并发数应为 1、2 或 3。')
}
// Estimates need resource occupancy and dependencies, not instructions
// for a future delivery. Full steps remain required for every saved plan.
type DraftStep = Pick<Step, 'id' | 'owner' | 'minutes' | 'deps'> & Partial<Pick<Step, 'title' | 'kind' | 'prompt'>>
function timings(c: Company, input: string) {
  return list(json(input)).map((s): DraftStep => {
    object(s, 'id title owner kind prompt minutes deps')
    const { kind, minutes, deps = [] } = s
    if (typeof s.id !== 'string' || !s.id.trim()) throw Error('请给每项任务一个唯一的文本编号 id。')
    if (typeof s.owner !== 'string' || !s.owner.trim()) throw Error('请在每项任务的 owner 填写在职员工姓名。')
    if (Array.isArray(deps) && deps.some(d=>typeof d !== 'string' || !d.trim()))
      throw Error('deps 只接受前置任务文本编号的数组。')
    if (kind !== undefined && kind !== 'facts' && kind !== 'actions' && kind !== 'risks' && kind !== 'summary')
      throw Error('请核对任务类型。')
    if (typeof minutes !== 'number' || !Array.isArray(deps)) throw Error('请核对预计分钟数和依赖。')
    const title = s.title === undefined ? undefined : text(s.title)
    const prompt = s.prompt === undefined ? undefined : text(s.prompt)
    return { id: text(s.id), owner: byName(c, text(s.owner)).id, minutes, deps: deps.map(text), title, kind, prompt }
  })
}
function steps(c: Company, input: string): Step[] {
  return timings(c, input).map(({ title, kind, prompt, ...timing }) => {
    if (!title || !kind || !prompt) throw Error('保存排期需为每项任务提供 title、kind 和 prompt。')
    return { ...timing, title, kind, prompt }
  })
}
function plan(c: Company, a: Record<string, string>, old?: DeliveryProject) {
  const next: Plan = {
    title: a.title ?? old?.title, goal: a.goal ?? old?.goal, source: a.source ?? old?.source,
    due: a.due ? parseScheduleTime(a.due) : old?.due ?? NaN,
    steps: a.steps ? steps(c, a.steps) : old ? draftSchedulePlan(old).steps : [],
  }
  validatePlan(c, next)
  return next
}
const stepSchema = 'steps 字段为 JSON 数组字符串，每项含 id（1 至 64 位英数字、短横线或下划线）、title、owner 姓名、kind 为 facts/actions/risks/summary、prompt、minutes 数字、deps 前置编号数组。'
const schema = '材料选 source 正文或 file 本公司办公稿编号或 attachment 附件。due 为本地 YYYY-MM-DDTHH:mm。' + stepSchema
const summarize = (p: DeliveryProject) => ({ id: p.id, title: p.title, rev: p.rev, due: p.due, started: scheduleLocked(p),
  approved: approved(p), steps: p.steps.map(s => ({ id: s.id, title: s.title, owner: p.names[s.owner], kind: s.kind,
    deps: s.deps, minutes: s.minutes, phase: p.states[s.id].phase, version: latest(p, s.id)?.number })) })
function planPreview(p: DeliveryProject) {
  return [p.goal, '截止 · ' + new Date(p.due).toLocaleString(), p.source, ...p.steps.map(step =>
    [step.id, step.title, p.names[step.owner], step.minutes + ' 分钟', '依赖 ' + (step.deps.join('、') || '无'), step.prompt].join(' · '))]
}
const planning: BusinessModule = {
  id: 63, name: '项目排期', related: [64,65,66,67],
  scope: '交付项目排期及工期试算，与普通目标项目分开。先查字段说明核对 steps 中的分工、分钟和依赖。estimate 试算只填 parallel 和 steps 数组字符串，每项仅需 id、owner 员工姓名、minutes 整数分钟及 deps 前置编号数组，不保存。create 新建交付排期必填 title、goal、due 本地日期时间、source 原文或 file、steps 数组字符串，保存前核对各步骤字段。list 无参数，提供 id、rev、active 和员工负荷，update 用 id 和 rev，复制另填 copy=yes。select 按 id 选中。查询历史事件和导出脱敏统计见项目回放，打包和附件校验见交付打包',
  actions: {
    list: action('列出交付排期、当前项目、版本、依赖和人员负荷。与目标项目分开。', '', ({ c }) =>
      ({ observation: { active: c.portfolio?.active, projects: c.portfolio?.projects.map(summarize) ?? [],
        people: c.staff.map(s => ({ name: s.name, ...staffScheduleStatus(c, s) })) } })),
    estimate: action('按已有排期 id 或拟定的 steps 二选一试算，parallel 为并发 1–3。steps 为 JSON 数组字符串，每项只需 id、owner 员工姓名、minutes 整数分钟、deps 前置编号数组，无前置用空数组。', 'id? steps? parallel?', ({ c }, a) => {
      if (!!a.id === !!a.steps) throw Error('请选择已有排期或提供任务列表。')
      return { observation: scheduleSteps(a.id ? find(c, a.id).steps : timings(c, a.steps), concurrency(a.parallel)) }
    }),
    create: action('新建交付排期，含目标和此次授权原文。' + schema, 'title goal source? file? due steps', async (ctx, a) => {
      const { c, draft } = ctx
      const source = await material(ctx, { body: a.source, file: a.file }, 12000)
      const p = savePlan(c, plan(c, { ...a, source }))
      return change(draft, '新建交付排期 · ' + p.title, planPreview(p), summarize(p), 'local')
    }),
    select: action('切换当前交付排期。', 'id', ({ c, draft }, a) => {
      const p = find(c, a.id)
      c.portfolio!.active = p.id
      return change(draft, '选中排期 · ' + p.title, [], summarize(p), 'local')
    }),
    update: action('按当前排期版本 rev 调整，copy=yes 可复制成独立排期。' + schema,
      'id rev title? goal? source? file? due? steps? copy?', async (ctx, a) => {
        const { c, draft } = ctx
        const copy = flag(a.copy)
        const old = copy ? find(c, a.id) : active(c, a.id)
        if (old.rev !== positive(a.rev)) throw Error('排期版本已变化。')
        const source = a.file ? await material(ctx, { body: a.source, file: a.file }, 12000) : a.source ?? old.source
        const p = savePlan(c, plan(c, { ...a, source }, old), copy ? undefined : old)
        return change(draft, (copy ? '复制' : '调整') + '交付排期 · ' + p.title, planPreview(p), summarize(p), 'local')
      }),
  },
}

const execution: BusinessModule = {
  id: 64, name: '并行执行', related: [63],
  scope: '交付排期的批次。项目排期 list 提供当前 id 和 rev。inspect 用 id 与 engine，run 另需 rev。本机摘录用 local，员工模型用 model',
  actions: {
    inspect: action('核对当前批次的所有未交稿任务、依赖、人员和限制。canRun 表示本批能否执行，issue 为空表示未发现阻碍。engine 为 local 本机摘录或 model 计费。', 'id engine parallel?', ({ c }, a) => {
      const p = active(c, a.id)
      if (a.engine !== 'local' && a.engine !== 'model') throw Error('无效执行方式。')
      const q = previewExecution(c, p, a.engine, concurrency(a.parallel))
      return { observation: { id: p.id, title: p.title, rev: p.rev, engine: a.engine, queue: q.queue.map(s => s.id),
        tasks: q.queue.map(s => ({ id: s.id, title: s.title, owner: p.names[s.owner], deps: s.deps })),
        left: q.left, issue: q.error, canRun: !q.error && q.queue.length > 0,
        checkPrevious: retryExecution(p), owners: q.owners.map(o => ({ name: o.name, ready: !!o.signature })) } }
    }),
    run: action('确认后按当前排期执行未完成项。engine 为 local 或 model，parallel 为 1–3。未知费用需本人已核账，明确要求重试才填 retry=yes。', 'id rev engine parallel? retry?', ({ c, ports }, a) => {
      const { engine } = a
      const p = active(c, a.id)
      if (p.rev !== positive(a.rev) || (engine !== 'model' && engine !== 'local')) throw Error('请核对排期版本及执行方式。')
      const parallel = concurrency(a.parallel)
      const checkPrevious = engine === 'model' && retryExecution(p)
      if (checkPrevious !== flag(a.retry)) throw Error('请先核对旧请求与费用，再决定是否重试。')
      const q = previewExecution(c, p, engine, parallel)
      if (q.error || !q.queue.length) throw Error(q.error || '没有待执行任务。')
      // A model batch sends material to each owner's own route, which one spend
      // bound cannot express, so it asks. A local batch runs without a model.
      return {
        observation: { staged: true, count: q.queue.length },
        preview: [p.title + ' · 排期 v' + p.rev + ' · 并发 ' + parallel,
          engine === 'model' ? '模型最多调用 ' + q.queue.length + ' 次，包含原文、前置成果、返工意见。' : '本机摘录，不调用员工模型。',
          ...(checkPrevious ? ['我已核对之前的请求和费用，批准本次重试。'] : []),
          ...q.owners.map(o => [o.name, o.route].filter(Boolean).join(' · ')),
          p.goal, p.source, ...q.queue.map(s => p.names[s.owner] + ' · ' + s.title + ' · ' + s.prompt)],
        effect: engine === 'local' ? 'local' : undefined,
        execute: async signal => {
          signal.throwIfAborted()
          const live = ports.read()
          const current = active(live, a.id)
          if (!ports.current() || JSON.stringify(current) !== JSON.stringify(p) ||
            previewExecution(live, current, engine, parallel).signature !== q.signature) throw Error('执行授权或排期已变化。')
          const start = Date.now()
          let status: 'done' | 'failed' | 'stopped' = 'failed'
          try {
            const result = await runExecution(live, { approved: true, retryConfirmed: checkPrevious, concurrency: parallel,
              engine, signal, model: ports.decide, mutate: ports.write, canWrite: ports.current })
            status = result.status
            return p.title + ' · ' + ({ done: '已交稿', failed: '执行有失败', stopped: '已停止' })[status] +
              ' · 成功 ' + result.completed + ' 项，失败 ' + result.failed + ' 项，调用 ' + result.calls + ' 次'
          } finally {
            trace(c.id, { module: 64, step: engine === 'model' ? '模型批次执行' : '本地批次执行', run: p.id,
              status: signal.aborted ? 'stopped' : status, start, end: Math.max(start, Date.now()) })
          }
        },
      }
    }),
  },
}

const approval: BusinessModule = {
  id: 65, name: '版本审批', related: [63,66],
  scope: '交付排期稿件。项目排期 list 查排期 id 与任务编号 step，inspect 查看稿件，decide 还要稿次 version 和决定 decision',
  actions: {
    inspect: action('核查指定任务版本、引用、相对上一稿的差异行数、审批阻碍和下游影响。detail=yes 按要求仅向本人显示全文和行差异。', 'id step version? detail?', ({ c }, a) => {
      const p = find(c, a.id)
      const step = p.steps.find(s => s.id === a.step)
      if (!step) throw Error('未找到该任务。')
      const state = p.states[step.id]
      const v = a.version ? state.versions[positive(a.version) - 1] : latest(p, step.id)
      if (!v) throw Error('未找到所选稿件版本。')
      const diff = compareLines(state.versions[v.number - 2]?.body ?? '', v.body)
      if (flag(a.detail)) return show('仅本人查看 · ' + p.title + ' · ' + step.title + ' V' + v.number,
        ['原文', p.source, '稿件', v.body, '与上一版差异', ...diff.filter(d => d.kind !== 'same')
          .map(d => (d.kind === 'add' ? '＋' + d.right : '－' + d.left) + ' · ' + d.value)].join('\n'))
      const { cited, missing } = approvalEvidence(p.source, v.body)
      return { observation: { id: p.id, step: step.id, current: state.versions.length, phase: state.phase,
        version: v.number, inputs: v.inputs, cited, missing, blockers: approvalBlockers(p, step, v),
        affected: approvalImpact(p, step.id).map(x => x.id), additions: diff.filter(d => d.kind === 'add').length,
        deletions: diff.filter(d => d.kind === 'remove').length } }
    }),
    decide: action('针对当前稿件，decision=approve 批准、return 退回并填 note、revise 另存修订并填 body。本人核准全文后生效。',
      'id step version decision note? body?', ({ c, draft }, a) => {
        const p = active(c, a.id)
        const step = p.steps.find(s => s.id === a.step)
        const v = latest(p, a.step)
        const version = positive(a.version)
        const { decision } = a
        if (!step || !v || v.number !== version) throw Error('任务或版本不符。')
        if ((decision === 'return') !== !!a.note || (decision === 'revise') !== !!a.body)
          throw Error('只有退回需要意见，只有另存修订需要新正文。')
        const affected = approvalImpact(p, step.id).map(s => s.title)
        // editProject operates on the isolated proposal. No approval is persisted until
        // the user sees the exact revision, its sources and downstream invalidations.
        const next = editProject(c, p, q => {
          if (decision === 'approve') approveStep(q, step.id, version, true)
          else if (decision === 'return') returnStep(q, step.id, version, a.note, true)
          else if (decision === 'revise') reviseStep(q, step.id, version, a.body, true)
          else throw Error('请明确审批决定。')
        })
        const label = decision === 'approve' ? '批准' : decision === 'return' ? '退回' : '另存修订'
        const preview = ['原文 · ' + p.source, '当前稿 · ' + v.body,
          ...step.deps.map(id => '前置稿 · ' + id + ' V' + v.inputs[id]),
          ...(a.note ? ['意见 · ' + a.note] : []), ...(a.body ? ['新正文 · ' + a.body] : []),
          ...(decision !== 'approve' && affected.length ? ['将失效 · ' + affected.join('、')] : [])]
        // Approving or returning is the owner's review ("本人核准全文后生效").
        // A revision only appends a new version.
        return change(draft, label + ' · ' + p.title + ' / ' + step.title + ' V' + version, preview, summarize(next),
          decision === 'revise' ? 'local' : 'approval')
      }),
  },
}

const packaging: BusinessModule = {
  id: 66, name: '交付打包', related: [63,65],
  scope: '交付排期的 ZIP。项目排期 list 提供当前排期 id 和批准状态。pack 用 id 创建下载包。verify 校验本轮已上传的 ZIP 附件，要求与批准版本对照时只填排期 id，不传文件名、附件字段或摘要。以 verified 和 matchedProject 为准，不要重新打包或逐稿检查来替代附件校验',
  actions: {
    verify: action('校验本次附件中的交付 ZIP。核对批准版本须提供交付排期 id，系统直接读取附件，不需要其他参数。', 'id?', async ({ c, ports, signal }, a) => {
      const input = ports.attachment
      if (!input || input.size > maxPackageSize) throw Error('请选择不超过 2 MB 的交付 ZIP 附件。')
      const { manifest, sha256 } = await verifyPackage(new Uint8Array(await input.arrayBuffer()), a.id ? find(c, a.id) : undefined)
      signal.throwIfAborted()
      return { observation: { verified: true, matchedProject: !!a.id, sha256, tasks: manifest.tasks.length, source: manifest.source } }
    }),
    pack: action('为已全部批准的当前排期生成并下载交付 ZIP。steps 可选逗号分隔编号，source=yes 才附带完整原文。', 'id steps? source?', async ({ c, ports, signal }, a) => {
      const p = active(c, a.id)
      const snapshot = JSON.stringify(p)
      const source = flag(a.source)
      const out = await packProject(p, { ids: a.steps?.split(',').map(s => s.trim()), source })
      const { manifest, sha256 } = await verifyPackage(out.bytes, p)
      signal.throwIfAborted()
      const note = manifest.tasks.length + ' 项交付 · ' + (manifest.files.length + 2) + ' 个文件 · ' +
        (source ? '含完整来源' : '不含来源文件') + ' · SHA-256 ' + sha256
      return {
        observation: { staged: true, count: manifest.tasks.length, source },
        preview: ['下载交付包 · ' + p.title, note, ...manifest.tasks.map(s => s.title + ' V' + s.version + '\n' + latest(p, s.id)!.body),
          ...(source ? [p.source] : [])],
        effect: 'local',
        execute: async activeSignal => {
          activeSignal.throwIfAborted()
          if (!ports.current()) throw Error('当前授权已失效。')
          let receipt = ''
          if (!ports.write(live => {
            if (live.id !== c.id) throw Error('公司已切换。')
            editProject(live, p, q => {
              if (!approved(q) || JSON.stringify(q) !== snapshot) throw Error('审批版本已变更。')
              record(q, { type: 'export', at: Date.now(), note })
            })
            receipt = download(out.name, out.bytes, 'application/zip')
          })) throw Error(receipt ? '已请求下载，但记录未保存，请先核对。' : '未能请求下载。')
          return receipt + ' SHA-256 ' + sha256
        },
      }
    }),
  },
}

const playback: BusinessModule = {
  id: 67, name: '项目回放', related: [63,66],
  scope: '交付排期的实际事件历史。用项目排期 list 取得排期 id。replay 查看事件时间线，export 下载脱敏统计，两者都需要 id',
  actions: {
    replay: action('按交付排期和事件位置回放，缺省为最新。含最近 20 个事件及失效原因。', 'id position?', ({ c }, a) => {
      const p = find(c, a.id)
      const view = replayProject(p, a.position ? positive(a.position, p.events.length) : p.events.length)
      const from = Math.max(0, view.step - 20)
      return { observation: { ...view, rows: view.rows.map(({ marks, ...row }) => ({ ...row, changedAt: marks.at(-1)?.step })),
        events: p.events.slice(from, view.step).map(({ type, at, step, version }, i) =>
          ({ type, at, step, version, position: from + i + 1, cause: playbackCause(p, from + i + 1) })) } }
    }),
    export: action('下载全项目脱敏回放统计。', 'id', ({ c }, a) => {
      const p = find(c, a.id)
      return saveText('consors-replay.json', playbackReport(p), [p.title, '仅含序号、相对时间和统计。'])
    }),
  },
}
export const projectPlanning = [planning, execution, approval, packaging, playback]
