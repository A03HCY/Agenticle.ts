import axios, { AxiosInstance } from 'axios'
import { BaseLLMProvider } from './base.js'
import { ReasonTagParser } from '../tools/parser.js'
import { LLMConfig, LLMChunk, LLMResponse } from '../types/llm.js'
import { Message, ToolCall } from '../types/message.js'
import { ToolDefinition } from '../types/tool.js'
import { messagesAsOpenAI } from '../tools/content.js'


export interface OpenAICompatConfig extends LLMConfig {
    providerType: 'openai-compat'
    reasonTag?: string
    headers?: Record<string, string>
}

export class OpenAICompatProvider extends BaseLLMProvider {
    config: OpenAICompatConfig
    private http: AxiosInstance

    constructor(config: OpenAICompatConfig) {
        super()
        this.config = config

        this.http = axios.create({
            baseURL: this.normalizeBaseURL(config.baseURL),
            timeout: config.timeout ?? 60_000,
            headers: {
                'Content-Type': 'application/json',
                ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
                ...(config.headers ?? {})
            }
        })
    }

    private normalizeBaseURL(url?: string): string {
        if (!url) return 'https://api.openai.com/v1'
        return url.replace(/\/+$/, '')
    }

    async getModels(): Promise<string[]> {
        try {
            const resp = await this.http.get('/models')
            const data = resp.data?.data ?? []
            return data.map((m: any) => m.id).filter(Boolean)
        } catch (e: any) {
            const fallback = this.config.defaultModel
            return fallback ? [fallback] : []
        }
    }

    async *invoke(params: {
        model: string
        messages: Message[]
        tools?: ToolDefinition[] | any[]
        temperature?: number
    }): AsyncGenerator<LLMChunk, LLMResponse, unknown> {
        const body: any = {
            model: params.model,
            messages: messagesAsOpenAI(params.messages),
            stream: true,
            stream_options: { include_usage: true }
        }
        if (params.temperature !== undefined) body.temperature = params.temperature
        if (params.tools && params.tools.length > 0) {
            body.tools = params.tools.map(toOpenAITool)
        }

        const resp = await this.http.post('/chat/completions', body, {
            responseType: 'stream',
            validateStatus: () => true
        })

        if (resp.status < 200 || resp.status >= 300) {
            const errText = await readAllStream(resp.data)
            throw new Error(`OpenAI-compat HTTP ${resp.status}: ${errText}`)
        }

        let contentAcc = ''
        let reasoningAcc = ''
        const toolCallsAcc = new Map<number, ToolCall>()
        let usage: LLMResponse['usage'] | undefined

        const parser = this.config.reasonTag
            ? new ReasonTagParser(this.config.reasonTag)
            : null

        let buffer = ''
        const stream = resp.data as NodeJS.ReadableStream

        for await (const raw of stream) {
            buffer += raw.toString('utf-8')

            const lines = buffer.split('\n')
            buffer = lines.pop() ?? ''

            for (const line of lines) {
                const trimmed = line.trim()
                if (!trimmed || !trimmed.startsWith('data:')) continue

                const payload = trimmed.slice(5).trim()
                if (payload === '[DONE]') continue

                let json: any
                try {
                    json = JSON.parse(payload)
                } catch {
                    continue
                }

                if (json.usage) usage = json.usage

                const delta = json.choices?.[0]?.delta
                if (!delta) continue

                if (typeof delta.reasoning_content === 'string' && delta.reasoning_content.length) {
                    reasoningAcc += delta.reasoning_content
                    yield { reasoningDelta: delta.reasoning_content }
                }

                if (typeof delta.content === 'string' && delta.content.length) {
                    if (parser) {
                        const r = parser.feed(delta.content)
                        if (r.reasoningDelta) {
                            reasoningAcc += r.reasoningDelta
                            yield { reasoningDelta: r.reasoningDelta }
                        }
                        if (r.contentDelta) {
                            contentAcc += r.contentDelta
                            yield { contentDelta: r.contentDelta }
                        }
                    } else {
                        contentAcc += delta.content
                        yield { contentDelta: delta.content }
                    }
                }

                if (Array.isArray(delta.tool_calls)) {
                    for (const tc of delta.tool_calls) {
                        const idx: number = tc.index ?? 0
                        let acc = toolCallsAcc.get(idx)
                        if (!acc) {
                            acc = {
                                id: tc.id ?? '',
                                type: 'function',
                                function: { name: '', arguments: '' }
                            }
                            toolCallsAcc.set(idx, acc)
                        }
                        if (tc.id) acc.id = tc.id
                        if (tc.function?.name) acc.function.name += tc.function.name
                        if (tc.function?.arguments) acc.function.arguments += tc.function.arguments

                        yield {
                            toolCallDelta: {
                                index: idx,
                                id: tc.id,
                                name: tc.function?.name,
                                arguments: tc.function?.arguments
                            }
                        }
                    }
                }
            }
        }

        if (parser) {
            const tail = parser.end()
            if (tail.reasoningDelta) {
                reasoningAcc += tail.reasoningDelta
                yield { reasoningDelta: tail.reasoningDelta }
            }
            if (tail.contentDelta) {
                contentAcc += tail.contentDelta
                yield { contentDelta: tail.contentDelta }
            }
        }

        const tool_calls = [...toolCallsAcc.entries()]
            .sort((a, b) => a[0] - b[0])
            .map(([, v]) => v)

        const result: LLMResponse = { content: contentAcc }
        if (reasoningAcc) result.reasoning = reasoningAcc
        if (tool_calls.length > 0) result.tool_calls = tool_calls
        if (usage) result.usage = usage
        return result
    }
}

function toOpenAITool(t: any): any {
    if (t?.type === 'function' && t?.function?.name) return t
    return {
        type: 'function',
        function: {
            name: t.name,
            description: t.description,
            parameters: t.inputSchema ?? { type: 'object', properties: {} }
        }
    }
}

async function readAllStream(stream: NodeJS.ReadableStream): Promise<string> {
    let s = ''
    for await (const chunk of stream) s += chunk.toString('utf-8')
    return s
}
