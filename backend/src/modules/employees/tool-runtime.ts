import {
  blockedPlugins,
  definePlugin,
  pluginSelectionIssue,
  runPlugin,
} from '../../../../shared/plugins/m55-sdk.mjs'
import { previewDestination, runMcp } from './adapters/mcp.ts'
import { createGrantedTools } from './application/grant-tools.ts'

export const {
  validateGrants, validateToolArguments, grantedTools, grantedToolName, executeTool, previewTool,
} = createGrantedTools({
  blockedPlugins, definePlugin, pluginSelectionIssue, runPlugin,
  previewDestination, runMcp, transport: fetch,
})
