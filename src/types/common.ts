import { Message } from './message.js'
import { ToolDefinition } from './tool.js'


export type RunInput = string | Message | Message[]

export interface AsToolOptions {
    name?: string
    inputSchema?: Record<string, any>
    argMapper?: (args: any) => RunInput
    terminateToolDef?: ToolDefinition
}
