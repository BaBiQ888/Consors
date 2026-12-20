import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'

// Simulate typing through the DOM setter so React sees a user change.
export async function fillField(node, value) {
  assert.ok(node && !node.disabled, 'Expected an editable field')
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value').set
  setter.call(node, value)
  node.dispatchEvent(new node.ownerDocument.defaultView.Event('input', { bubbles: true }))
  await delay(16)
}
