import { type ModuleEntry } from './registry'
import { type ModuleProps, modelFor } from '../../modules/platform/application/workspace'
import { type WorkbenchProps } from './contracts'
import { gateway } from '../../modules/employees/application/pi'
import { useLayoutEffect, useState } from 'react'

export function PanelHost({
  info,
  context,
  read,
}: {
  info: ModuleEntry
  context: ModuleProps
  read: WorkbenchProps['read']
}) {
  const [controller] = useState(() => new AbortController())
  const { c, duty } = context
  useLayoutEffect(() => () => controller.abort(), [controller])
  const [model] = useState(() =>
    duty && gateway()
      ? modelFor(c.id, read, () => duty.check(true), controller.signal, context.canWrite)
      : undefined,
  )
  const { Panel } = info
  return <Panel {...context} model={model} />
}
