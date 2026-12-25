import type { BusinessModule } from './contracts'
import { documents } from './projectDocuments'
import { projectProcedures } from './projectProcedures'
import { projectQuality } from './projectQuality'
import { workflow } from './projectWorkflow'
import { projectPlanning } from './projectPlanning'

export const projects: BusinessModule[] = [
  documents, ...projectProcedures, ...projectQuality, workflow, ...projectPlanning,
]
