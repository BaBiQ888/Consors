import { restore } from '../../../shared/domain/office/model'
import { type Session } from '../hooks/useSession'
import { type Companies } from '../hooks/useCompanies'

export function backupActions({
  confirmedReload,
  dataRef,
  save,
  switchTo,
  toast,
  viewVersions,
}: Pick<
  Session & Companies,
  'confirmedReload' | 'dataRef' | 'save' | 'switchTo' | 'toast' | 'viewVersions'
>) {
  function reloadWorkspace() {
    confirmedReload.current = true
    window.location.reload()
  }
  function retryWorkspace() {
    save(dataRef.current, true)
    viewVersions(false)
    toast('已恢复工作区保存，请重新执行未提交的操作。')
  }
  function recoverWorkspace(raw: string) {
    const current = dataRef.current
    if (!switchTo(restore(raw, current.companies), true, current)) return
    viewVersions(false)
    toast('已恢复为独立公司，原公司保留。')
  }

  return { reloadWorkspace, retryWorkspace, recoverWorkspace }
}
