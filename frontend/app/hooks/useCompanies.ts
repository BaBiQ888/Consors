import { type Company, type Save, advance, restore } from '../../../shared/domain/office/model'
import { exportSnapshot } from '../../modules/platform/application/cloud'
import { useRef } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'
import { type Layout } from './useLayout'

export function useCompanies({
  c,
  dataRef,
  duty,
  resetLayout,
  resetNavigation,
  save,
  toast,
}: Pick<
  Session & Navigation & Layout,
  | 'c'
  | 'dataRef'
  | 'duty'
  | 'resetLayout'
  | 'resetNavigation'
  | 'save'
  | 'toast'
>) {
  function switchTo(team: Company, create = false, base?: Save) {
    if (dataRef.current.active !== c.id) return false
    const s = structuredClone(base ?? dataRef.current)
    if (create) s.companies.push(structuredClone(team))
    s.active = team.id
    if (duty && (create || base)) {
      const existing = new Set(dataRef.current.companies.map((x) => x.id))
      for (const added of s.companies) {
        if (existing.has(added.id)) continue
        // Imported sessions have no live service identity.
        delete added.employeeSessions
      }
    }
    // The service clock stages overdue speeches with the same bounded retry
    // queue as ordinary meetings. Switching must never create a local session.
    advance(s.companies.find((x) => x.id === s.active)!, Date.now(), !duty)
    if (!save(s, !!base)) return false
    duty?.check(true)

    resetLayout()
    resetNavigation()
    toast('已进入 ' + team.name)
    return true
  }
  const importRef = useRef<HTMLInputElement>(null)
  function exportFile() {
    try {
      exportSnapshot(c)
    } catch (err) {
      toast((err as Error).message)
    }
  }
  async function importFile(file?: File) {
    if (!file) return
    if (file.size > 8 * 1024 * 1024) {
      toast('请选择小于 8 MB 的公司存档')
      return
    }
    try {
      switchTo(restore(await file.text(), dataRef.current.companies), true)
    } catch (err) {
      toast((err as Error).message)
    }
  }
  return { switchTo, importRef, exportFile, importFile }
}
export type Companies = ReturnType<typeof useCompanies>
