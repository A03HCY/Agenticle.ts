import { Message } from './message.js'
import { LLMChunk, LLMResponse } from './llm.js'


export interface TrackInfo {
    name: string
    safecode: string
    hostType: 'agent' | 'group'
}

export type TrackPath = TrackInfo[]

export type EventType =
    | 'llm:start'
    | 'llm:chunk'
    | 'llm:end'
    | 'llm:retry'
    | 'agent:start'
    | 'agent:end'
    | 'agent:max_loop'
    | 'group:start'
    | 'group:end'
    | 'tool:start'
    | 'tool:end'

export interface BasicEvent {
    eventType: EventType
    track: TrackPath
    timestamp: number
}

export interface LLMChunkEvent extends BasicEvent {
    eventType: 'llm:chunk'
    chunk: LLMChunk
}

export interface LLMEndEvent extends BasicEvent {
    eventType: 'llm:end'
    response: LLMResponse
}

export interface AgentStartEvent extends BasicEvent {
    eventType: 'agent:start'
}

export interface GroupStartEvent extends BasicEvent {
    eventType: 'group:start'
}

export interface GroupEndEvent extends BasicEvent {
    eventType: 'group:end'
    output: Message
}

export interface AgentEndEvent extends BasicEvent {
    eventType: 'agent:end'
    output: Message
}

export interface ToolStartEvent extends BasicEvent {
    eventType: 'tool:start'
    toolName: string
    arguments: string
}

export interface ToolEndEvent extends BasicEvent {
    eventType: 'tool:end'
    toolName: string
    result: string
}

export interface LLMRetryEvent extends BasicEvent {
    eventType: 'llm:retry'
    attempt: number
    maxRetry: number
    error: string
}

export interface AgentMaxLoopEvent extends BasicEvent {
    eventType: 'agent:max_loop'
    maxLoop: number
}

export interface LLMStartEvent extends BasicEvent {
    eventType: 'llm:start'
    model: string
}

export type Event =
    | LLMStartEvent
    | LLMChunkEvent
    | LLMEndEvent
    | LLMRetryEvent
    | AgentStartEvent
    | AgentEndEvent
    | GroupStartEvent
    | GroupEndEvent
    | AgentMaxLoopEvent
    | ToolStartEvent
    | ToolEndEvent