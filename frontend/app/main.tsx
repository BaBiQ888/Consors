import { OfficeShell } from './OfficeShell'
import { createRoot } from 'react-dom/client'
import { startWorkspace } from '../modules/platform/application/storage'

startWorkspace((storage) =>
  createRoot(document.getElementById('root')!).render(<OfficeShell storage={storage} />),
)
