import { Agent } from './agent.js'
import { Tool, ToolDefinition } from './tool.js'
import { Message } from './message.js'
import { Event, TrackPath } from './event.js'
import { RunInput, AsToolOptions } from './common.js'


export interface GroupRunOptions {
    terminateToolDef?: ToolDefinition
}

export interface GroupState {
    messages: Message[]
    lastSpeaker?: string
    turnCount: number
}

export interface Orchestrator {
    next(state: GroupState, agents: Map<string, Agent>): Promise<Agent | null | undefined> | Agent | null | undefined
}

export interface GroupConfig {
    name: string
    agents: Agent[]
    orchestrator: Orchestrator
    maxTurns?: number
}

export interface Group {
    config: GroupConfig
    safecode: string

    getHistory(): Message[]
    clearHistory(): this

    run(
        input?: RunInput,
        parentTrack?: TrackPath,
        options?: GroupRunOptions
    ): AsyncGenerator<Event, Message, unknown>

    asTool(description: string, opts?: AsToolOptions): Tool
}
