# Pi browser runtime

The MIT-licensed JavaScript modules come from the published 0.80.3 npm packages in [earendil-works/pi](https://github.com/earendil-works/pi).

- `agent.js` and `agent-loop.js` come from `@earendil-works/pi-agent-core/dist`.
- `event-stream.js` and `validation.js` come from `@earendil-works/pi-ai/dist/utils`.
- The sync script removes source map directives and redirects the compat import to the local `compat.js`. This module re-exports Pi's utilities and rejects implicit model calls, keeping the Node provider registry and credentials out of the browser.

To regenerate the subset without changing application dependencies, run the following from the repository root.

```sh
npm install --prefix /tmp/consors-pi-0803 --ignore-scripts @earendil-works/pi-agent-core@0.80.3 @earendil-works/pi-ai@0.80.3
node scripts/sync-pi.mjs /tmp/consors-pi-0803/node_modules/@earendil-works
```

The application supplies the stream function. The extractive tool works locally. The model adapter uses the same Pi loop with the optional local gateway.
