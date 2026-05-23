import { Tool, ToolDefinition } from './tool.js'
import { LLMProvider } from './llm.js'
import { Message, Role, MessageContentPart } from './message.js'
import { Event, TrackPath } from './event.js'
import { RunInput, AsToolOptions } from './common.js'


export interface AgentRunOptions {
    terminateToolDef?: ToolDefinition
}

export interface AgentConfig {
    name: string
    systemPrompt: string
    model: string
    maxLoop: number
    llm: LLMProvider
    maxRetry: number
    tools?: Tool[]
    terminateToolName?: string
}

export interface Agent {
    config: AgentConfig
    provider: LLMProvider
    model: string

    attachTool(tool: Tool | Tool[]): this
    detachTool(name: string): this
    
    attachMessage(msg: Message): this
    attachMessage(msgs: Message[]): this
    attachMessage(text: string): this
    attachMessage(role: Role, content: string | MessageContentPart[]): this
    getHistory(): Message[]
    clearHistory(): this
    
    run(
        input?: RunInput,
        parentTrack?: TrackPath,
        options?: AgentRunOptions
    ): AsyncGenerator<Event, Message, unknown>
    
    asTool(description: string, opts?: AsToolOptions): Tool
}
