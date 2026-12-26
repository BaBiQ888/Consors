import { useState, type ComponentProps } from 'react'
import type { Company } from '../../../../shared/domain/office/model'
import { log, uid } from '../../../../shared/domain/office/journal'
import { fileName, isReceipt } from '../../../../shared/domain/platform/work'
import type { ModuleProps } from '../../platform/application/workspace'
import { archiveTitle, deliveryTitle } from '../application/deliveryTitle'
import { Reader } from './DeliveryReader'
import { EntryWork, type EntryResult } from './EntryWork'

type Props = Omit<ComponentProps<typeof EntryWork>, 'applied' | 'onApply' | 'applyLabel' | 'archiveControl'> &
  Pick<ModuleProps, 'mutate'> & {
    verifyCurrent?: (live: Company) => boolean
    openFile?: (id: string) => void
  }

// An accepted autonomous draft is copied into the file centre only when
// requested. No role assignment, M13 checklist or second bill is inferred.
function archived(c: Company, item: EntryResult) {
  return c.tasks.find(
    (t) =>
      t.state === 'done' &&
      t.owner === item.owner &&
      t.work?.attempt === item.id &&
      (t.fileVersions?.[0]?.body ?? t.work.body) === item.result,
  )
}

function ArchiveControl({ c, item, disabled, save, openFile }: {
  c: Company
  item: EntryResult
  disabled: boolean
  save: (title: string) => void
  openFile?: (id: string) => void
}) {
  const task = archived(c, item)
  const [name, rename] = useState(() => deliveryTitle(
    c.staff.find((p) => p.id === item.owner)?.name || '', item.result, item.updated,
  ))
  const [open, show] = useState(false)
  if (task)
    return (
      <div className="ws-stack">
        <small>已采用 · {fileName(task.title)}</small>
        <button type="button" className="link" aria-expanded={openFile ? undefined : open}
          onClick={() => openFile ? openFile(task.id) : show(!open)}>
          {open ? '收起文件' : '打开文件'}
        </button>
        {open && <Reader task={task} />}
      </div>
    )
  return (
    <div className="ws-stack">
      <label className="ws-field">
        文件名（.md）
        <input
          type="text"
          aria-label="交稿文件名"
          value={name}
          maxLength={38}
          disabled={disabled}
          onChange={(ev) => rename(ev.target.value)}
        />
      </label>
      <button
        type="button"
        className="ws-btn"
        disabled={disabled || !name.trim()}
        onClick={() => save(name)}
      >
        另存到文件中心
      </button>
    </div>
  )
}

export function EntryArchive({ mutate, verifyCurrent, openFile, ...props }: Props) {
  const { c, origin } = props
  function save(item: EntryResult, name?: string) {
    const ok = mutate((live) => {
      if (
        c.id !== live.id ||
        origin.kind !== item.origin.kind ||
        origin.id !== item.origin.id ||
        !item.origin.version ||
        (verifyCurrent && !verifyCurrent(live)) ||
        live.m17?.suspended.includes(item.owner) ||
        !live.staff.some((s) => s.id === item.owner)
      )
        throw Error('来源或员工已变化，请核对原工作单。')
      if (archived(live, item)) return
      if (origin.kind === 'schedule') {
        const plan = live.duty?.ledger?.schedules?.find((s) => s.id === origin.id)
        if (
          plan?.mode !== 'autonomous' ||
          plan.owner !== item.owner ||
          plan.version !== item.origin.version
        )
          throw Error('计划已变化，请刷新后核对。')
      } else if (
        origin.kind === 'private' || origin.kind === 'agent' || origin.kind === 'audit' ||
        origin.kind === 'mission' || origin.kind === 'delegate'
      ) {
        if (origin.id !== item.owner) throw Error('仅可归档本人的交稿。')
      } else if (origin.kind !== 'team') throw Error('此入口不支持归档。')
      const isGoalProject = origin.kind === 'team' && origin.id.startsWith('goal-')
      const project = isGoalProject ? live.goalProjects?.find((p) => p.id === origin.id) : undefined
      if (isGoalProject && project?.owner !== item.owner)
        throw Error('项目或负责人已变化，请核对原工作单。')
      if (live.tasks.length >= 10000 || live.tasks.some((t) => t.work?.attempt === item.id))
        throw Error('文件已存在或工作记录达到上限，请检查文件中心。')
      const label = {
        team: '团队自主交付',
        schedule: '周期自主交付',
        mission: '目标派工自主交付',
        delegate: '主管托管自主交付',
        private: '私聊自主交稿',
        agent: '私聊自主交稿',
        audit: '私聊自主交稿',
      }[origin.kind]
      const work = {
        engine: 'model' as const,
        name: label,
        sourceName: '已验收工作单 · ' + item.id,
        sourceSize: item.result.length,
        prompt: item.goal,
        attempt: item.id,
        step: '已归档' as const,
        trace: [label, '已在自主工作单验收', '另存到文件中心'],
        body: item.result,
        finished: item.updated,
      }
      if (!isReceipt(work, 'done')) throw Error('交付内容无效，请核对原工作单。')
      const title = archiveTitle(name || label)
      live.tasks.unshift({
        id: uid(),
        title,
        owner: item.owner,
        state: 'done',
        round: 1,
        created: item.created,
        started: item.created,
        elapsed: 0,
        work,
      })
      project?.files.unshift(item.id)
      project?.fileOwners?.unshift(item.owner)
      log(live, '已归档 · ' + title)
    }, '已另存到文件中心')
    if (!ok) throw Error('未能保存交付，请核对公司、员工和存档后重试。')
  }
  return (
    <EntryWork
      {...props}
      onApply={save}
      applied={(item) => !!archived(c, item)}
      archiveControl={(item, disabled, saveFile) => (
        <ArchiveControl key={item.id} c={c} item={item} disabled={disabled} save={saveFile} openFile={openFile} />
      )}
    />
  )
}
