import { desktopTools } from './fileDesktop'
import { workspaceTools } from './fileWorkspace'
import type { BusinessModule } from './contracts'

export const files: BusinessModule[] = [workspaceTools(), desktopTools()]
