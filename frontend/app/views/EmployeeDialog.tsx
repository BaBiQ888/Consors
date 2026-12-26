import { AgentSettings } from '../../modules/employees/views/AgentSettings'
import { Compose, Reader } from '../../modules/employees/views/Delivery'
import { DutyPanel } from '../../modules/platform/views/Briefing'
import { MissionForm } from '../../modules/employees/views/Mission'
import { type ShellState } from '../hooks/useShell'

export function EmployeeDialog({
  assignTo,
  composeGoal,
  interaction,
  page,
  briefingCommand,
  c,
  duty,
  dutyError,
  e,
  error,
  jumpFromBrief,
  markSeen,
  budgetTarget,
  budgetFirst,
  modal,
  mutate,
  now,
  retryId,
  saveAgent,
  saveBody,
  sendAssignment,
  sending,
  suggestion,
  t,
}: Pick<
  ShellState,
  | 'assignTo'
  | 'composeGoal'
  | 'interaction'
  | 'page'
  | 'briefingCommand'
  | 'c'
  | 'duty'
  | 'dutyError'
  | 'e'
  | 'error'
  | 'jumpFromBrief'
  | 'markSeen'
  | 'budgetTarget'
  | 'budgetFirst'
  | 'modal'
  | 'mutate'
  | 'now'
  | 'retryId'
  | 'saveAgent'
  | 'saveBody'
  | 'sendAssignment'
  | 'sending'
  | 'suggestion'
  | 't'
>) {
  const note =
    composeGoal === undefined && page === 'employee' && e?.id === assignTo && !retryId
      ? interaction.draft(assignTo) : undefined
  return (
    <>
      {modal === 'agentSettings' ? (
        e && <AgentSettings c={c} staff={e} error={error} save={saveAgent} />
      ) : modal === 'brief' ? (
        duty && (
          <DutyPanel
            budgetTarget={budgetTarget}
            budgetFirst={budgetFirst}
            c={c}
            error={dutyError}
            now={now}
            command={briefingCommand}
            mark={markSeen}
            jump={jumpFromBrief}
          />
        )
      ) : modal === 'mission' || modal === 'delegate' ? (
        <MissionForm
          key={JSON.stringify([c.id, modal, retryId, suggestion?.id])}
          mutate={mutate}
          supervised={modal === 'delegate'}
          suggestion={suggestion}
          c={c}
          retry={c.tasks.find((y) => y.id === retryId)}
          send={sendAssignment}
          error={error}
        />
      ) : modal === 'compose' ? (
        <Compose
          company={c}
          mutate={mutate}
          owner={assignTo}
          initialGoal={composeGoal ?? note?.goal}
          retry={c.tasks.find((y) => y.id === retryId)}
          pending={sending ?? note?.material}
          send={(input) => {
            if (sendAssignment(input) && note && input.owner === assignTo)
              interaction.edit(assignTo, { goal: '' })
          }}
          error={error}
        />
      ) : modal === 'reader' ? (
        <Reader key={JSON.stringify([c.id, t!.id, t!.work?.attempt])} task={t!} save={saveBody}
          project={c.goalProjects?.find((p) => p.files.includes(t!.work!.attempt))?.title}
          owner={c.staff.find((s) => s.id === t!.owner)?.name} />
      ) : null}
    </>
  )
}
