import { Agent, AgentConfig, AgentRunOptions } from '../types/agent.js'
import { Tool, ToolDefinition } from '../types/tool.js'
import { LLMProvider, LLMResponse } from '../types/llm.js'
import { Message, MessageContentPart, Role } from '../types/message.js'
import { Event, TrackPath } from '../types/event.js'
import { RESPOND_TASK_TOOL_NAME, respondTaskDef } from './builtins.js'
import { RunInput, AsToolOptions } from '../types/common.js'
import { genSafecode, ev } from '../tools/helper.js'


export class BaseAgent implements Agent {
    config: AgentConfig
    safecode: string

    private messages: Message[] = []
    private tools: Map<string, Tool> = new Map()

    constructor(config: AgentConfig) {
        this.config = {
            ...config,
            maxLoop: config.maxLoop ?? 10,
            maxRetry: config.maxRetry ?? 2
        }
        this.safecode = genSafecode()
        if (config.tools && config.tools.length > 0) this.attachTool(config.tools)
    }

    get provider(): LLMProvider { return this.config.llm }
    get model(): string { return this.config.model }

    
    private get terminateToolName(): string {
        return this.config.terminateToolName ?? RESPOND_TASK_TOOL_NAME
    }
    
    private get terminateToolDef(): ToolDefinition {
        const name = this.terminateToolName
        if (name === RESPOND_TASK_TOOL_NAME) {
            return respondTaskDef
        }
        return {
            name,
            description: `You MUST call this tool to end your task and return your final response.`,
            inputSchema: {
                type: 'object',
                properties: {
                    content: { type: 'string', description: 'Your final response message.' }
                },
                required: ['content']
            }
        }
    }

    // ---- 工具管理 ----

    attachTool(tool: Tool | Tool[]): this {
        const arr = Array.isArray(tool) ? tool : [tool]
        for (const t of arr) {
            if (t.name === this.terminateToolName) continue
            this.tools.set(t.name, t)
        }
        return this
    }

    detachTool(name: string): this {
        this.tools.delete(name)
        return this
    }

    attachMessage(msg: Message): this
    attachMessage(msgs: Message[]): this
    attachMessage(text: string): this
    attachMessage(role: Role, content: string | MessageContentPart[]): this
    attachMessage(
        arg1: Message | Message[] | Role | string,
        arg2?: string | MessageContentPart[]
    ): this {
        if (Array.isArray(arg1)) {
            this.messages.push(...arg1)
        } else if (typeof arg1 === 'string') {
            if (arg2 !== undefined) {
                this.messages.push({ role: arg1 as Role, content: arg2 })
            } else {
                this.messages.push({ role: 'user', content: arg1 })
            }
        } else {
            this.messages.push(arg1)
        }
        return this
    }

    getHistory(): Message[] { return [...this.messages] }
    clearHistory(): this { this.messages = []; return this }

    async *run(
        input?: RunInput,
        parentTrack: TrackPath = [],
        options?: AgentRunOptions
    ): AsyncGenerator<Event, Message, unknown> {
        if (input !== undefined) this.attachMessage(input as any)
        const myTrack: TrackPath = [
            ...parentTrack,
            { name: this.config.name, safecode: this.safecode, hostType: 'agent' }
        ]
        yield ev('agent:start', myTrack, {})
        const activeTerminateToolDef = options?.terminateToolDef ?? this.terminateToolDef
        const activeTerminateToolName = activeTerminateToolDef.name
        const toolList: ToolDefinition[] = [
            ...[...this.tools.values()]
                .filter(t => t.name !== activeTerminateToolName)
                .map(t => ({
                    name: t.name,
                    description: t.description,
                    inputSchema: t.inputSchema
                })),
            activeTerminateToolDef
        ]
        let finalOutput: Message | null = null
        for (let loop = 0; loop < this.config.maxLoop; loop++) {
            const llmMessages: Message[] = [
                { role: 'system', content: this.config.systemPrompt },
                ...this.messages
            ]
            let llmResponse: LLMResponse
            
            try {
                llmResponse = yield* this.invokeWithRetry(llmMessages, toolList, myTrack)
            } catch (e: any) {
                throw e
            }

            yield ev('llm:end', myTrack, { response: llmResponse })
            const assistantMsg: Message = {
                role: 'assistant',
                name: this.config.name,
                content: llmResponse.content,
                ...(llmResponse.reasoning ? { reasoning: llmResponse.reasoning } : {}),
                ...(llmResponse.tool_calls ? { tool_calls: llmResponse.tool_calls } : {})
            }
            this.messages.push(assistantMsg)
            const toolCalls = llmResponse.tool_calls ?? []
            if (toolCalls.length === 0) {
                this.messages.push({
                    role: 'user',
                    content: `[system] You did not call any tool. You MUST call "${activeTerminateToolName}" to finish, or call another tool to continue.`
                })
                continue
            }
            
            let respondContent: string | null = null
            for (const tc of toolCalls) {
                const argsRaw = tc.function.arguments || '{}'
                let parsedArgs: any = {}
                try { parsedArgs = JSON.parse(argsRaw) } catch {}
                const isRespondTask = tc.function.name === activeTerminateToolName
                if (!isRespondTask) {
                    yield ev('tool:start', myTrack, {
                        toolName: tc.function.name,
                        arguments: argsRaw
                    })
                }
                let result = ''
                if (isRespondTask) {
                    if (typeof parsedArgs.content === 'string') {
                        result = parsedArgs.content
                    } else if (parsedArgs && typeof parsedArgs === 'object') {
                        const keys = Object.keys(parsedArgs)
                        if (keys.length === 1) {
                            result = String(parsedArgs[keys[0]])
                        } else {
                            result = JSON.stringify(parsedArgs)
                        }
                    } else {
                        result = String(parsedArgs ?? '')
                    }
                    respondContent = result
                } else {
                    const tool = this.tools.get(tc.function.name)
                    if (!tool) {
                        result = `Error: tool "${tc.function.name}" not found.`
                    } else {
                        try {
                            const toolGen = tool.execute(parsedArgs, myTrack)
                            while (true) {
                                const r = await toolGen.next()
                                if (r.done) { result = r.value; break }
                                yield r.value
                            }
                        } catch (e: any) {
                            result = `Error: ${e?.message ?? String(e)}`
                        }
                    }
                }
                if (!isRespondTask) {
                    yield ev('tool:end', myTrack, {
                        toolName: tc.function.name,
                        result
                    })
                }
                this.messages.push({
                    role: 'tool',
                    tool_call_id: tc.id,
                    content: result
                })
            }
            if (respondContent !== null) {
                finalOutput = {
                    role: 'assistant',
                    name: this.config.name,
                    content: respondContent
                }
                break
            }
        }
        if (!finalOutput) {
            yield ev('agent:max_loop', myTrack, { maxLoop: this.config.maxLoop })
            finalOutput = {
                role: 'assistant',
                name: this.config.name,
                content: `[Agent "${this.config.name}" terminated: maxLoop=${this.config.maxLoop} reached without calling ${activeTerminateToolName}]`
            }
        }
        yield ev('agent:end', myTrack, { output: finalOutput })
        return finalOutput
    }

    private async *invokeWithRetry(
        messages: Message[],
        tools: ToolDefinition[],
        track: TrackPath
    ): AsyncGenerator<Event, LLMResponse, unknown> {
        const maxRetry = this.config.maxRetry
        let lastError: any = null

        for (let attempt = 0; attempt <= maxRetry; attempt++) {
            yield ev('llm:start', track, { model: this.config.model })
            if (attempt > 0) {
                yield ev('llm:retry', track, {
                    attempt,
                    maxRetry,
                    error: String(lastError?.message ?? lastError)
                })
            }
            try {
                const gen = this.config.llm.invoke({
                    model: this.config.model,
                    messages,
                    tools
                })
                while (true) {
                    const r = await gen.next()
                    if (r.done) return r.value
                    yield ev('llm:chunk', track, { chunk: r.value })
                }
            } catch (e) {
                lastError = e
                if (attempt === maxRetry) throw e
            }
        }
        throw lastError
    }

    asTool(description: string, opts?: AsToolOptions): Tool {
        const template = this
        const toolName = opts?.name ?? this.config.name
        const inputSchema = opts?.inputSchema ?? {
            type: 'object',
            properties: {
                input: { type: 'string', description: 'Task description for the sub-agent.' }
            },
            required: ['input']
        }
        const argMapper: (args: any) => RunInput =
            opts?.argMapper ??
            ((args: any) =>
                typeof args?.input === 'string' ? args.input : JSON.stringify(args ?? {}))

        return {
            name: toolName,
            description,
            inputSchema,
            async *execute(args: any, track: TrackPath): AsyncGenerator<Event, string, unknown> {
                const child = template.fork()
                const seed = argMapper(args)
                const gen = child.run(seed, track, { terminateToolDef: opts?.terminateToolDef })
                while (true) {
                    const r = await gen.next()
                    if (r.done) {
                        const out = r.value
                        return typeof out.content === 'string'
                            ? out.content
                            : JSON.stringify(out.content)
                    }
                    yield r.value
                }
            }
        }
    }

    fork(): BaseAgent {
        const sibling = new BaseAgent({ ...this.config, tools: undefined })
        for (const [k, v] of this.tools) sibling.tools.set(k, v)
        return sibling
    }
}
