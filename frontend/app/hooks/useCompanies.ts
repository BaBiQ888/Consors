import { type Company, type Save, advance, restore } from '../../../shared/domain/office/model'
import { attachCompanies, samplePair, sampleRole } from '../../modules/organization/application/expansion'
import { demoName, makeDemo } from '../../demos/demo'
import { exportSnapshot } from '../../modules/platform/application/cloud'
import { practiceCompany, practiceName } from '../../demos/operationsDemo'
import { useRef, useState } from 'react'
import { type Session } from './useSession'
import { type Navigation } from './useNavigation'
import { type Layout } from './useLayout'

export function useCompanies({
  c,
  dataRef,
  duty,
  go,
  resetLayout,
  resetNavigation,
  save,
  setDemoCompare,
  setWorkspace,
  toast,
  viewProjectFiles,
}: Pick<
  Session & Navigation & Layout,
  | 'c'
  | 'dataRef'
  | 'duty'
  | 'go'
  | 'resetLayout'
  | 'resetNavigation'
  | 'save'
  | 'setDemoCompare'
  | 'setWorkspace'
  | 'toast'
  | 'viewProjectFiles'
>) {
  const [loadingDemo, setLoadingDemo] = useState(false)
  function switchTo(team: Company, create = false, base?: Save) {
    if (dataRef.current.active !== c.id) return false
    const s = structuredClone(base ?? dataRef.current)
    if (create) s.companies.push(structuredClone(team))
    s.active = team.id
    if (duty && (create || base)) {
      const existing = new Set(dataRef.current.companies.map((x) => x.id))
      for (const added of s.companies) {
        if (existing.has(added.id)) continue
        // The example companies were assembled offline before admission.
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
  async function expansion() {
    if (loadingDemo) return
    setLoadingDemo(true)
    try {
      const old = dataRef.current.companies.find((x) => sampleRole(x) === '委托方')
      const pair = old ? undefined : await samplePair()
      const current = dataRef.current
      if (current.active !== c.id) return
      const client = old ?? pair![0]
      if (!switchTo(client, false, pair ? attachCompanies(current, pair) : current)) return
      setWorkspace({ id: 20 })
      toast('已进入成长示例，两家公司的业务独立保存')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setLoadingDemo(false)
    }
  }
  async function practice() {
    if (loadingDemo) return
    setLoadingDemo(true)
    try {
      const old = dataRef.current.companies.find((x) => x.name === practiceName)
      const example = old || (await practiceCompany())
      if (dataRef.current.active !== c.id) return
      if (!switchTo(example, !old)) return
      setWorkspace({ id: 12 })
      toast('已进入独立示例公司，收入和成本均为演示数据')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setLoadingDemo(false)
    }
  }
  async function demo() {
    if (loadingDemo) return
    setLoadingDemo(true)
    try {
      const existing = dataRef.current.companies.find((x) => x.name === demoName)
      const example = existing || (await makeDemo())
      if (dataRef.current.active !== c.id) return
      if (!switchTo(example, !existing)) return
      go('library')
      if (example.projects?.length) {
        setDemoCompare(true)
        viewProjectFiles(example.projects[0].id)
      }
    } catch (err) {
      toast((err as Error).message)
    } finally {
      setLoadingDemo(false)
    }
  }

  return { switchTo, importRef, exportFile, importFile, expansion, practice, demo, loadingDemo }
}
export type Companies = ReturnType<typeof useCompanies>
