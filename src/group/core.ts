import { Group, GroupConfig, GroupRunOptions } from '../types/group.js'
import { Agent } from '../types/agent.js'
import { Tool } from '../types/tool.js'
import { Message } from '../types/message.js'
import { Event, TrackPath } from '../types/event.js'
import { RunInput, AsToolOptions } from '../types/common.js'
import { BaseAgent } from '../agent/core.js'
import { createBlackboardTools, respondGroupTaskDef } from './builtins.js'
import { genSafecode, ev } from '../tools/helper.js'


export interface ManagerGroupConfig {
    name: string
    manager: BaseAgent
    members: Agent[]
    exposeBlackboardToMembers?: boolean
}

export class ManagerGroup implements Group {
    config: GroupConfig
    safecode: string

    private manager: BaseAgent
    private blackboard = new Map<string, string>()
    private blackboardTools: Tool[]

    constructor(private managerConfig: ManagerGroupConfig) {
        this.safecode = genSafecode()
        this.manager = managerConfig.manager

        this.blackboardTools = createBlackboardTools(this.blackboard)

        this.manager.attachTool(this.blackboardTools)

        for (const member of managerConfig.members) {
            if (managerConfig.exposeBlackboardToMembers && member instanceof BaseAgent) {
                member.attachTool(this.blackboardTools)
            }

            const memberTool = member.asTool(
                `Delegate a sub-task to member agent "${member.config.name}". `
            )
            this.manager.attachTool(memberTool)
        }

        this.config = {
            name: managerConfig.name,
            agents: [this.manager, ...managerConfig.members],
            orchestrator: {
                next: () => this.manager
            }
        }
    }
    
    attachTool(tool: Tool | Tool[]): this {
        const arr = Array.isArray(tool) ? tool : [tool]
        
        this.manager.attachTool(arr)
        
        for (const member of this.managerConfig.members) {
            if (member instanceof BaseAgent) {
                member.attachTool(arr)
            }
        }
        return this
    }

    getHistory(): Message[] {
        return this.manager.getHistory()
    }

    clearHistory(): this {
        this.manager.clearHistory()
        this.blackboard.clear()
        return this
    }

    getBlackboard(): Map<string, string> {
        return this.blackboard
    }

    async *run(
        input?: RunInput,
        parentTrack: TrackPath = [],
        options?: GroupRunOptions
    ): AsyncGenerator<Event, Message, unknown> {
        const myTrack: TrackPath = [
            ...parentTrack,
            { name: this.config.name, safecode: this.safecode, hostType: 'group' }
        ]

        yield ev('group:start', myTrack, {})

        const terminateToolDef = options?.terminateToolDef ?? respondGroupTaskDef

        const gen = this.manager.run(input, myTrack, { terminateToolDef })
        let finalOutput: Message

        while (true) {
            const r = await gen.next()
            if (r.done) {
                finalOutput = r.value
                break
            }
            yield r.value
        }

        const history = this.manager.getHistory()
        const lastAssistant = [...history]
            .reverse()
            .find(m => m.role === 'assistant' && m.tool_calls && m.tool_calls.length > 0)
        
        const tc = lastAssistant?.tool_calls?.find(t => t.function.name === terminateToolDef.name)
        if (tc) {
            let deliveryKeys: string[] = []
            try {
                const parsed = JSON.parse(tc.function.arguments || '{}')
                if (Array.isArray(parsed.delivery_keys)) {
                    deliveryKeys = parsed.delivery_keys
                }
            } catch {}

            if (deliveryKeys.length > 0) {
                let deliverables = '\n\n=== Delivered Blackboard Content ==='
                for (const key of deliveryKeys) {
                    const val = this.blackboard.get(key)
                    if (val !== undefined) {
                        deliverables += `\n\n[File/Key: "${key}" (length: ${val.length})]\n\n${val}\n`
                    } else {
                        deliverables += `\n\n[File/Key: "${key}" (Not found in blackboard)]\n`
                    }
                }
                finalOutput.content += deliverables
            }
        }

        yield ev('group:end', myTrack, { output: finalOutput })
        return finalOutput
    }

    asTool(description: string, opts?: AsToolOptions): Tool {
        const template = this
        const toolName = opts?.name ?? this.config.name
        const inputSchema = opts?.inputSchema ?? {
            type: 'object',
            properties: {
                input: { type: 'string', description: 'Task description for the group.' }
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
                const childGroup = template.fork()
                const seed = argMapper(args)
                const gen = childGroup.run(seed, track, { terminateToolDef: opts?.terminateToolDef })
                while (true) {
                    const r = await gen.next()
                    if (r.done) {
                        return typeof r.value.content === 'string'
                            ? r.value.content
                            : JSON.stringify(r.value.content)
                    }
                    yield r.value
                }
            }
        }
    }

    fork(): ManagerGroup {
        return new ManagerGroup({
            name: this.config.name,
            manager: this.manager.fork(),
            members: this.config.agents.slice(1).map(a => (a as BaseAgent).fork()),
            exposeBlackboardToMembers: this.managerConfig.exposeBlackboardToMembers
        })
    }
}
