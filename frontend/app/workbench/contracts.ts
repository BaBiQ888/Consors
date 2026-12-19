import { type ModuleProps } from '../../modules/platform/application/workspace'

export type WorkbenchProps = Omit<ModuleProps, 'model' | 'share'> & {
  launchVersions: () => void
  start: number
  practice: () => void
  expansion: () => void
  hasGrowth: boolean
  hasDemo: boolean
  loadingDemo: boolean
  close: () => void
  notice: string
  volatile: boolean
  read: () => ModuleProps['c']
}
