import {
  blockedPlugins,
  definePlugin,
  pluginSelectionIssue,
  runPlugin,
} from '../../../../shared/plugins/m55-sdk.mjs'
import { previewDestination, runMcp } from './adapters/mcp.ts'
import { createGrantedTools } from './application/grant-tools.ts'
import { allowsTextTool, staffTextCatalog, transformText } from '../../generated/worker.js'

export const {
  validateGrants, validateToolArguments, grantedTools, grantedToolName, executeTool, previewTool,
} = createGrantedTools({
  staffTextCatalog, allowsTextTool, transformText,
  blockedPlugins, definePlugin, pluginSelectionIssue, runPlugin,
  previewDestination, runMcp, transport: fetch,
})
