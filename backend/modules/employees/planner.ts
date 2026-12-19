import { runDecisionModel } from './adapters/decision-model.ts'
import { planTurn } from './application/plan-turn.ts'
import type { ChooseInput } from './model-ports.ts'

// The model adapter is selected here. The application only sees the decision port.
export function decideTurn(input: ChooseInput) {
  const { transport = fetch, modelAdapter } = input
  return planTurn(input, (request) => runDecisionModel({ ...request, transport, modelAdapter }))
}

export { decideTurn as decide71 }
