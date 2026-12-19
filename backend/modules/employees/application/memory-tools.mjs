import {
  isMemoryText,
  isMemoryToken,
  memoryLimit,
  validMemoryIndex,
} from '../../../../shared/contracts/memory.mjs'
import { check, exact, id, validateArgs69 } from '../domain/schema.mjs'
import { granted, rootOf, sessionOf } from '../domain/turns.mjs'
import { remainingTurns } from './loop-state.mjs'
import { spaceOf } from './sessions.mjs'

export const recallMemory = 'recall_memory'
const receipt = '已按需查阅本人授权的长期记忆。'
const stale = '长期记忆授权或回执已变化，请核对后重新派工。'
const validSlot = (slot) => Number.isSafeInteger(slot) && slot >= 1 && slot <= memoryLimit

function reference(state, task) {
  const root = rootOf(state, task)
  const refs = root?.memories?.filter((r) => r.owner === task.owner)
  if (!refs?.length) return
  const [ref] = refs
  check(
    refs.length === 1 &&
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
function reads(task) {
  const events = task.history.filter((e) => e.type === 'tool' && e.name === recallMemory)
  const valid =
    events.length <= 2 &&
    events.every(
      (e) =>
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

function tool(slots) {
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
export function memoryTools(state, task) {
  if (task.engine !== 'model' || !['queued', 'thinking', 'running'].includes(task.phase)) return []
  if (!reference(state, task)) return []
  const remaining = remainingTurns(state, task)
  if (!Number.isSafeInteger(remaining) || remaining <= (task.phase === 'queued' ? 1 : 0)) return []
  const used = reads(task)
  if (!used || used.length >= 2) return []
  const slots = Array.from({ length: memoryLimit }, (_, i) => i + 1)
  return [tool(slots.filter((slot) => !used.some((e) => e.args.slot === slot)))]
}

function titlesFor(repo, space, ref) {
  const item = repo?.index(space, ref.owner, ref.session)
  check(validMemoryIndex({ items: [item] }, [ref]) && item.revision === ref.revision, stale)
  return item.titles
}

export function executeMemory(state, task, call, repo, space) {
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
  validateArgs69(allowed, call.args)
  const titles = titlesFor(repo, space, reference(state, task))
  check(call.args.slot <= titles.length, '本次长期记忆序号不可用。')
  return receipt
}

// Only invoked from the budgeted decision adapter. Nothing below is attached
// to the durable task, passed to a plugin or shared between decisions.
export function readMemory(repo, { key, state, task }) {
  const ref = reference(state, task)
  if (!ref) return
  const { owner, session, revision } = ref
  const space = spaceOf(key)
  const titles = titlesFor(repo, space, ref)
  check(titles.length > 0, stale)
  const observations = new Map()
  for (const event of reads(task) ?? []) {
    const { slot } = event.args
    if (slot > titles.length) continue
    const entry = repo.get(space, owner, session, revision, slot)
    check(entry?.title === titles[slot - 1] && isMemoryText(entry.text), stale)
    observations.set(event, entry.text)
  }
  return {
    input: { titles, observations },
    verify() {
      const current = titlesFor(repo, space, ref)
      check(current.length === titles.length && current.every((t, i) => t === titles[i]), stale)
    },
  }
}

export function visibleMemoryTools(tools, memory) {
  if (!tools.some((t) => t.name === recallMemory)) return tools
  return tools.flatMap((entry) => {
    if (entry.name !== recallMemory) return [entry]
    const slots = entry.parameters.properties.slot.enum.filter((n) => n <= memory?.titles.length)
    return slots.length ? [{ ...entry, parameters: tool(slots).parameters }] : []
  })
}
