import type { Appearance } from '../../../shared/domain/office/appearance'
import { type FormEvent } from 'react'
import { applyOfficeCommand, commitOfficeCommand } from '../application/formCommands'
import { createFromTemplate } from '../../../shared/domain/office/industries'
import { log } from '../../../shared/domain/office/model'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'
import { type Assignments } from './useAssignments'
import { type Layout } from './useLayout'
import { type Companies } from './useCompanies'

export function useForms({
  c,
  close,
  data,
  dataRef,
  employee,
  go,
  look,
  modal,
  mutate,
  remember,
  resetLayout,
  selected,
  setError,
  setSelected,
  staffPage,
  switchTo,
  template,
  toast,
}: Pick<
  Session & Navigation & Assignments & Layout & Companies,
  | 'c'
  | 'close'
  | 'data'
  | 'dataRef'
  | 'employee'
  | 'go'
  | 'look'
  | 'modal'
  | 'mutate'
  | 'remember'
  | 'resetLayout'
  | 'selected'
  | 'setError'
  | 'setSelected'
  | 'staffPage'
  | 'switchTo'
  | 'template'
  | 'toast'
>) {
  function submit(event: FormEvent<HTMLFormElement>, appearance?: Appearance | null) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const val = (name: string) => String(form.get(name) || '').trim(),
      name = val('name')
    if (['create', 'rename', 'department', 'hire', 'edit'].includes(modal || '') && !name) {
      setError('名称不能为空')
      return
    }
    if (modal === 'create' || modal === 'rename') {
      if (data.companies.some((y) => y.name === name && (modal === 'create' || y.id !== c.id))) {
        setError('已有同名公司')
        return
      }
      if (modal === 'create') {
        try {
          switchTo(createFromTemplate(name, template), true, dataRef.current)
        } catch (e) {
          setError((e as Error).message)
        }
        return
      }
      if (
        mutate((x) => {
          x.name = name
          log(x, '公司更名为「' + name + '」')
        }, '公司名称已更新')
      )
        close()
      return
    }

    commitOfficeCommand(
      mutate,
      (team) => applyOfficeCommand(team, { modal, val, employee, selected, look, appearance }),
      (result) => {
        switch (result.kind) {
          case 'team':
            go('team')
            toast('部门已创建')
            break
          case 'staff':
            resetLayout()
            staffPage(result.id)
            toast(result.message)
            break
          case 'removed':
            remember()
            setSelected(result.selected)
            break
        }
        close()
      },
    )
  }

  return { submit }
}
export type Forms = ReturnType<typeof useForms>
