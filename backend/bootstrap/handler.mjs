import { createHandler } from '../http/gateway.mjs'

// Keep the optional smoke workflow out of the HTTP and business layers.
export function localHandler(settings, html, transport, duty, cloud, harness) {
  const verify = async (options) =>
    (await import('../../scripts/check-market.mjs')).checkMarket(options)
  return createHandler(settings, html, transport, duty, cloud, harness, verify)
}
