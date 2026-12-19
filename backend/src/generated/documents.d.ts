// Desktop encoder exported by the shared document bundle.
export type Format58 = 'docx' | 'xlsx' | 'txt'
export type Input58 = { name: string; text: string; goal?: string }
export function prepare58(input: Input58, format?: Format58): {
  name: string
  text: string
  goal: string
  format: Format58
  bytes: Uint8Array
  rows: string[][] | undefined
}
export const launchInput: Required<Input58>
export function officeProof(format: 'docx' | 'xlsx'): void
