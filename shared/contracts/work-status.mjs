// Public read model v1. Source IDs are operator-supplied navigation context,
// never proof of ownership or permission to fetch another document.
export const workStates = Object.freeze([
  'queued',
  'running',
  'waiting',
  'approval',
  'budget',
  'uncertain',
  'done',
  'history',
  'help',
  'failed',
  'stopped',
])
export const workOrigins = Object.freeze({
  private: '私聊',
  agent: '智能处理',
  audit: '资料核查',
  revision: '项目返工',
  chat: '项目群聊',
  meeting: '智能会议',
})
export function validWorkOrigin(value) {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === 2 &&
    Object.hasOwn(value, 'kind') &&
    Object.hasOwn(value, 'id') &&
    typeof value.kind === 'string' &&
    Object.hasOwn(workOrigins, value.kind) &&
    typeof value.id === 'string' &&
    /^[A-Za-z0-9_-]{1,64}$/.test(value.id)
  )
}
