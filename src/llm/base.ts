import { LLMProvider, LLMConfig, ModelCapability, LLMChunk, LLMResponse } from '../types/llm.js'
import { Message } from '../types/message.js'
import { getModelCapability } from './capability.js'


export abstract class BaseLLMProvider implements LLMProvider {
    abstract config: LLMConfig

    abstract getModels(): Promise<string[]>

    async availableModels(): Promise<Map<string, ModelCapability>> {
        const models = await this.getModels()
        const map = new Map<string, ModelCapability>()
        
        for (const m of models) {
            map.set(m, getModelCapability(m))
        }
        return map
    }

    abstract invoke(params: {
        model: string
        messages: Message[]
        tools?: any[]
        temperature?: number
    }): AsyncGenerator<LLMChunk, LLMResponse, unknown>
}
