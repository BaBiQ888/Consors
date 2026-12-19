// Keep the legacy build entry point and produce the three independent artifacts.
await import('./build-frontend.mjs')
await import('./build-server.mjs')
await import('./build-verification.mjs')
