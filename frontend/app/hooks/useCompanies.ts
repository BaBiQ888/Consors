import { type Company, type Save, restore } from '../../../shared/domain/office/model'
import { exportSnapshot } from '../../modules/platform/application/cloud'
import { desktopClient } from '../../infrastructure/transport/desktop'
import { desktopImport } from '../../modules/platform/application/desktopImport'
import { useRef, useState } from 'react'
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
    if (!save(s, !!base)) return false
    duty?.check(true)

    resetLayout()
    resetNavigation()
    if (!(desktopClient && create && base)) toast('已进入 ' + team.name)
    return true
  }
  const [preview, setPreview] = useState<ReturnType<typeof desktopImport>>()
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
      const raw = desktopClient
        ? new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
        : await file.text()
      if (dataRef.current.active !== c.id) return
      if (desktopClient) setPreview(desktopImport(raw, dataRef.current.companies))
      else switchTo(restore(raw, dataRef.current.companies), true)
    } catch (err) {
      toast((err as Error).message)
    }
  }
  async function confirmImport() {
    if (!preview || !desktopClient) return
    const current = dataRef.current
    try {
      if (current.active !== c.id || current.companies.some(company =>
        company.id === preview.copy.id || company.name === preview.copy.name))
        throw Error('公司列表已变化，请重新选择存档。')
      setPreview(undefined)
      if (!switchTo(preview.copy, true, current)) return
      await desktopClient.workspace.flush()
      toast('已保存副本 · ' + preview.copy.name)
    } catch (error) {
      setPreview(undefined)
      toast(error instanceof Error ? error.message : '导入未确认，请检查存档。')
    }
  }
  return { switchTo, importRef, exportFile, importFile, preview, confirmImport, cancelImport: () => setPreview(undefined) }
}
export type Companies = ReturnType<typeof useCompanies>
