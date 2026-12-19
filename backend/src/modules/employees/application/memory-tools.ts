import type { Decision, WorkTask, WorkState, DecisionTask, HistoryEntry, ToolDefinition, Memory, ToolCall } from '../domain/types.ts'
import type { EmployeeStore } from './employee-store.ts'
import type { MemoryObservation } from './ports.ts'
import {
  isMemoryText,
  isMemoryTitle,
  isMemoryLayer,
  memoryTitleKey,
  validMemoryList,
  isMemoryToken,
  memoryLimit,
  validMemoryIndex,
} from '../../../../../shared/contracts/memory.ts'
import { check, exact, id, validateToolArguments } from '../domain/schema.ts'
import { granted, rootOf, sessionOf } from '../domain/turns.ts'
import { remainingTurns } from './loop-state.ts'
import { spaceOf } from './sessions.ts'

export const recallMemory = 'recall_memory'
const receipt = '已按需查阅本人授权的长期记忆。'
const stale = '长期记忆授权或回执已变化，请核对后重新派工。'
const validSlot = (slot: unknown): slot is number => typeof slot === 'number' && Number.isSafeInteger(slot) && slot >= 1 && slot <= memoryLimit

function reference(state: WorkState, task: DecisionTask) {
  const root = rootOf(state, task)
  const refs = root?.memories?.filter((r) => r.owner === task.owner)
  if (!refs?.length) return
  const [ref] = refs
  check(
    ref && root && refs.length === 1 &&
      root.engine === 'model' &&
      task.engine === 'model' &&
      root.team.includes(task.owner) &&
      granted(state, task) &&
      exact(ref, ['owner', 'session', 'revision']) &&
      id(ref.session) &&
      isMemoryToken(ref.revision) &&
      sessionOf(state, task.owner)?.id === ref.session &&
      (task.session === ref.session || (task.phase === 'queued' && task.session === undefined)),
    stale,
  )
  return ref
}

// One receipt belongs to exactly one call and slot. A repeated call number,
// recovery event or incomplete journal cannot stand in for a successful read.
function reads(task: DecisionTask) {
  const events = task.history.filter((e) => e.type === 'tool' && e.name === recallMemory)
  const valid =
    events.length <= 2 &&
    events.every(
      (e): e is HistoryEntry & { args: { slot: number } } =>
        id(e.call) &&
        task.pending?.id !== e.call &&
        e.text === receipt &&
        exact(e.args, ['slot']) &&
        validSlot(e.args.slot) &&
        !task.history.some((other) => other !== e && other.call === e.call),
    ) &&
    new Set(events.map((e) => e.args.slot)).size === events.length
  return valid ? events : null
}

function tool(slots: number[]): ToolDefinition {
  return {
    kind: 'builtin',
    name: recallMemory,
    description:
      '按需查阅本人长期记忆。slot 为 memoryIndex 从 1 起的序号，每项任务至多读取两条不同记忆。仅供参考，须按当前证据核实。',
    parameters: {
      type: 'object',
      properties: { slot: { type: 'integer', enum: slots } },
      required: ['slot'],
      additionalProperties: false,
    },
  }
}

// Registration needs only the grant and receipts. The model and execution
// paths both narrow these slots against the current title index.
export function memoryTools(state: WorkState, task: WorkTask) {
  if (task.engine !== 'model' || !['queued', 'thinking', 'running'].includes(task.phase)) return []
  if (!reference(state, task)) return []
  const remaining = remainingTurns(state, task)
  if (remaining === undefined || !Number.isSafeInteger(remaining) || remaining <= (task.phase === 'queued' ? 1 : 0)) return []
  const used = reads(task)
  if (!used || used.length >= 2) return []
  const slots = Array.from({ length: memoryLimit }, (_, i) => i + 1)
  return [tool(slots.filter((slot) => !used.some((e) => e.args.slot === slot)))]
}

function indexFor(repo: EmployeeStore['memory'], space: string | undefined, ref: Memory | undefined) {
  check(space && ref, stale)
  const item = repo?.index(space, ref.owner, ref.session)
  check(item && validMemoryIndex({ items: [item] }, [ref]) && item.revision === ref.revision, stale)
  return item
}

export function executeMemory(
  state: WorkState, task: WorkTask, call: ToolCall, repo: EmployeeStore['memory'], space?: string,
) {
  const [allowed] = memoryTools(state, task)
  check(
    allowed &&
      task.phase === 'running' &&
      call?.name === recallMemory &&
      id(call.id) &&
      call.id === task.pending?.id &&
      task.pending.name === recallMemory &&
      exact(task.pending.args, ['slot']) &&
      task.pending.args.slot === call.args?.slot &&
      !task.history.some((e) => e.call === call.id),
    stale,
  )
  validateToolArguments(allowed, call.args)
  const { titles } = indexFor(repo, space, reference(state, task))
  check(validSlot(call.args.slot) && call.args.slot <= titles.length, '本次长期记忆序号不可用。')
  return receipt
}

// Only invoked from the budgeted decision adapter. Nothing below is attached
// to the durable task, passed to a plugin or shared between decisions.
export function readMemory(
  repo: EmployeeStore['memory'],
  { key, state, task }: { key: string; state: WorkState; task: DecisionTask },
) {
  const ref = reference(state, task)
  if (!ref) return
  const { owner, session, revision } = ref
  const space = spaceOf(key)
  const { titles, layers } = indexFor(repo, space, ref)
  check(repo && titles.length > 0, stale)
  const observations = new Map<HistoryEntry, string>()
  for (const event of reads(task) ?? []) {
    const { slot } = event.args
    if (slot > titles.length) continue
    const entry = repo.get(space, owner, session, revision, slot)
    check(entry && entry.title === titles[slot - 1] && isMemoryText(entry.text) &&
      (entry.layer ?? 'personal') === (layers?.[slot - 1] ?? 'personal'), stale)
    observations.set(event, entry.text)
  }
  const verify = () => {
    const current = indexFor(repo, space, ref)
    check(current.titles.length === titles.length && current.titles.every((title, i) =>
      title === titles[i] && (current.layers?.[i] ?? 'personal') === (layers?.[i] ?? 'personal')), stale)
  }
  // Defer the bounded local scan until a model actually searches and the
  // title index misses. Never keep the page across decisions or return text.
  function findText(keyword: string, slots: number[]) {
    check(repo, stale)
    verify()
    const page = repo.list(space, owner, session)
    check(validMemoryList(page, owner, session) && page.revision === revision &&
      page.entries.length === titles.length && page.entries.every((entry, i) =>
        entry.title === titles[i] && (entry.layer ?? 'personal') === (layers?.[i] ?? 'personal')), stale)
    const found = slots.find((slot) => {
      const entry = page.entries[slot - 1]
      return entry && memoryTitleKey(entry.text).includes(keyword)
    })
    verify()
    return found
  }
  return { input: { titles, layers, observations, findText }, verify }
}

// The model may describe an unread slot. Resolve it before dispatch so the
// scheduler still authorizes and persists only the original slot protocol.
export function resolveMemorySelection(
  decision: Decision, tools: ToolDefinition[], memory?: MemoryObservation,
): Decision {
  if (decision.action !== 'tool' || decision.name !== recallMemory ||
      (Object.keys(decision.args).length === 1 && Object.hasOwn(decision.args, 'slot')))
    return decision
  const invalid = { ...decision, args: {} }
  const reader = tools.find((t) => t.name === recallMemory)
  if (!reader || !memory) return invalid
  try {
    validateToolArguments(reader, decision.args)
    const { query, layer } = decision.args
    if (Object.hasOwn(decision.args, 'slot') || (query === undefined && layer === undefined) ||
      (query !== undefined && !isMemoryTitle(query)) || (layer !== undefined && !isMemoryLayer(layer)))
      return invalid
    const slots = reader.parameters.properties?.slot?.enum?.filter((slot): slot is number =>
      validSlot(slot) && slot <= memory.titles.length &&
      (layer === undefined || (memory.layers?.[slot - 1] ?? 'personal') === layer))
    if (!slots?.length) return invalid
    const keyword = query === undefined ? '' : memoryTitleKey(query)
    if (query !== undefined && !keyword) return invalid
    const titles = memory.titles.map(memoryTitleKey)
    const slot = !keyword ? slots[0] :
      slots.find((n) => titles[n - 1] === keyword) ??
      slots.find((n) => titles[n - 1]?.includes(keyword)) ??
      memory.findText?.(keyword, slots)
    return slot && slots.includes(slot) ? { ...decision, args: { slot } } : invalid
  } catch {
    // Retain the metered decision on stale data or a malformed search.
    return invalid
  }
}

export function visibleMemoryTools(tools: ToolDefinition[], memory?: MemoryObservation) {
  if (!tools.some((t) => t.name === recallMemory)) return tools
  return tools.flatMap((entry) => {
    if (entry.name !== recallMemory) return [entry]
    const slots = entry.parameters.properties?.slot?.enum?.filter(
      (n): n is number => validSlot(n) && n <= (memory?.titles.length ?? 0),
    ) ?? []
    if (!slots.length) return []
    const parameters: ToolDefinition['parameters'] = {
      type: 'object',
      properties: {
        slot: { type: 'integer', enum: slots },
        query: { type: 'string', minLength: 1, maxLength: 32 },
        layer: { type: 'string', enum: ['personal', 'preference', 'organization'] },
      },
      additionalProperties: false,
    }
    return [{
      ...entry, parameters,
      description: '按序号 slot 或用 query 关键词、layer 类别之一或二者结合检索本人获准的记忆。序号不能与筛选混用。先按标题精确匹配、包含，再查摘要内容，取目录中首个未读匹配。每项任务限读两条，仅供参考。',
    }]
  })
}
