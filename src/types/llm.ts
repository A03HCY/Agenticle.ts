import { Message, ToolCall } from './message.js'


export type ProviderType = 'openai-compat' | 'anthropic' | 'google' | string

export interface ModelCapability {
    id: string
    supportsThinking: boolean
    supportsTools: boolean
    supportsVision: boolean
    maxTokens?: number
}

export interface LLMConfig {
    providerType: ProviderType
    apiKey?: string
    baseURL?: string
    defaultModel?: string
    timeout?: number
}

export interface LLMChunk {
    contentDelta?: string
    reasoningDelta?: string
    toolCallDelta?: {
        index: number
        id?: string
        name?: string
        arguments?: string
    }
}

export interface LLMResponse {
    content: string
    reasoning?: string
    tool_calls?: ToolCall[]
    usage?: {
        prompt_tokens: number
        completion_tokens: number
        total_tokens: number
    }
}

export interface LLMProvider {
    config: LLMConfig;

    getModels(): Promise<string[]>

    availableModels(params: {
        override?: string
    }): Promise<Map<string, ModelCapability>>

    invoke(params: {
        model: string
        messages: Message[]
        tools?: any[]
        temperature?: number
    }): AsyncGenerator<LLMChunk, LLMResponse, unknown>
}