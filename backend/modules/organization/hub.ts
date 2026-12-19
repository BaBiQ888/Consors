import { connect } from './persistence/station.ts'
import type { Database } from '../../infrastructure/storage/database.ts'
import { inspectionStore } from './persistence/inspection-store.ts'
import { openCloud, type StationOptions } from './station.ts'
import { InspectionService } from './application/inspection-service.ts'

export function openHub({ path, database, invite, clock = Date.now, billing }: StationOptions) {
  const cloud = openCloud({ path, database, invite, clock, billing })
  let db: Database | undefined
  try {
    db = connect(path, database)
    const service = new InspectionService(inspectionStore(db), clock, cloud.request)
    return {
      request: service.request.bind(service),
      worker: cloud.worker,
      webhook: cloud.webhook,
      close() {
        service.stop()
        close()
      },
    }
  } catch (error) {
    close()
    throw error
  }

  function close() {
    try {
      if (!database) db?.close()
    } finally {
      cloud.close()
    }
  }
}
