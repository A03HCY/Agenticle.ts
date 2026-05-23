import { TrackPath, Event } from './event.js'

export interface ToolDefinition {
    name: string
    description: string
    inputSchema: Record<string, any>
}

export interface Tool extends ToolDefinition {
    execute(args: any, track: TrackPath): AsyncGenerator<Event, string, unknown>
}
