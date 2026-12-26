// This is also a standalone worker entry. Only the selected task's data crosses
// the worker boundary. Never interpolate project content into the worker script.
import { collect } from '../../../../shared/domain/platform/brief'
import type { Kind } from '../../../../shared/domain/projects/deliveryProject'

export type ExtractInput = {
  kind: Kind
  goal: string
  prompt: string
  source: string
  feedback: string
  inputs: { title: string; version: number; body: string }[]
}

export function assembleInputs(inputs: ExtractInput['inputs']): string {
  return inputs.map((d) => '## ' + d.title + ' · v' + d.version + '\n\n' + d.body).join('\n\n')
}

// An empty group is a request for material. Never turn it into a positive
// statement such as "no risks". The caller enforces the shared version limit.
export function extractStep(input: ExtractInput): string {
  if (input.kind === 'summary' && input.inputs.length) return assembleInputs(input.inputs)
  const { goal, source, prompt, kind, feedback } = input
  const groups = collect(
    [goal, prompt, feedback].join('\n'),
    { id: 'input', name: '项目资料', text: source },
    true,
  )
  const lines =
    kind === 'summary'
      ? [...groups.facts, ...groups.actions, ...groups.risks].sort((a, b) => a.line - b.line)
      : groups[kind]
  const only = feedback.match(/仅保留第\s*(\d+)\s*行/u)
  return lines
    .filter((item) => !only || item.line === Number(only[1]))
    .map((item) => item.value + '〔第 ' + item.line + ' 行〕')
    .join('\n')
}
