import { type ModuleProps } from '../../modules/platform/application/workspace'

export type WorkbenchProps = Omit<ModuleProps, 'model' | 'share'> & {
  launchVersions: () => void
  start: number
  close: () => void
  openOffice?: (target: 'team' | 'library' | 'budget') => void
  notice: string
  volatile: boolean
  read: () => ModuleProps['c']
}
