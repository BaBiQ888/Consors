import type { Database } from '../../infrastructure/storage/database.ts'
import { routeFor } from '../../providers/model-routes.ts'
import { generate } from '../../generation.ts'
import { createKernel } from '../runtime/kernel.ts'
import type { SessionService } from '../employees/application/sessions.ts'
import type { EmployeeSession } from '../employees/domain/session.ts'
import { execute } from '../../generated/worker.js'
import { openLedger } from './persistence/ledger.ts'
import { DutyController } from './application/controller.ts'
import { createDutyService } from './application/duty-service.ts'
import type { Kernel, Settings } from './ports.ts'
import type { Prices } from './domain/budget.ts'

export { rates } from '../../providers/model-routes.ts'
export interface DutyOptions {
  path: string
  database?: Database
  settings: Settings
  prices?: Prices
  transport?: typeof fetch
  sessions?: SessionService
  kernel?: Kernel
  worker?: typeof execute
  clock?: () => number
}

// SQLite and PostgreSQL bootstraps share this composition root. The same
// kernel and session queue are used by the employee and duty entry points.
export function openDuty({
  path, database, settings, prices = settings.prices ?? null, transport = fetch,
  sessions, kernel = createKernel<EmployeeSession>(sessions), worker = execute, clock = Date.now,
}: DutyOptions) {
  const { db: _connection, ...ledger } = openLedger(path, database)
  const { commands, ...service } = createDutyService({
    ledger, settings, prices, transport, sessions, kernel, worker, clock, routeFor, generate,
  })
  const { request } = new DutyController(commands)
  return { request, ...service, canSnapshot: ledger.canSnapshot }
}
