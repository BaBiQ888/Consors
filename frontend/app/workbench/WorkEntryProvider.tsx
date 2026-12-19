import type { ContextType, ReactNode } from 'react'
import { EntryContext } from '../../modules/employees/hooks/entryClient'
import { WorkTransferContext } from '../../modules/employees/hooks/workTransfer'

type Props = ContextType<typeof EntryContext> & {
  prepare: ContextType<typeof WorkTransferContext>
  children: ReactNode
}

export function WorkEntryProvider({ children, prepare, canWrite, openWork }: Props) {
  return (
    <EntryContext.Provider value={{ canWrite, openWork }}>
      <WorkTransferContext.Provider value={prepare}>{children}</WorkTransferContext.Provider>
    </EntryContext.Provider>
  )
}
