import type { BusinessModule } from './contracts'
import { skills } from './resourceSkills'
import { library, retrieval } from './resourceBooks'
import { memories, learning } from './resourceMemory'
import { context, store } from './resourceContext'
import { plugins } from './resourcePlugins'
import { web, delivery } from './resourceResearch'

export const resources: BusinessModule[] = [
  skills, library, memories, web, retrieval, learning, context, store, plugins, delivery,
]
