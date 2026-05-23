import { Tool, ToolDefinition } from '../types/tool.js'
import { Event, TrackPath } from '../types/event.js'


export const RESPOND_GROUP_TASK_TOOL_NAME = 'respond_group_task'

export const respondGroupTaskDef: ToolDefinition = {
    name: RESPOND_GROUP_TASK_TOOL_NAME,
    description:
        'You MUST call this tool to end the entire group work and submit deliverables. ' +
        'Specify the blackboard keys you want to deliver to the upper agent or user.',
    inputSchema: {
        type: 'object',
        properties: {
            content: {
                type: 'string',
                description: 'Your final summary or message to the upper agent or user.'
            },
            delivery_keys: {
                type: 'array',
                items: { type: 'string' },
                description: 'The blackboard keys (e.g., ["app.py", "review.txt"]) containing files/data you want to deliver.'
            }
        },
        required: ['content']
    }
}

export function createBlackboardTools(blackboard: Map<string, string>): Tool[] {
    return [
        {
            name: 'read_blackboard',
            description: 'Read the content of a file/key from the shared blackboard.',
            inputSchema: {
                type: 'object',
                properties: {
                    key: { type: 'string', description: 'The filename or key to read, e.g., "readme.md".' }
                },
                required: ['key']
            },
            async *execute(args: { key: string }, track: TrackPath): AsyncGenerator<Event, string, unknown> {
                const content = blackboard.get(args.key)
                if (content === undefined) {
                    return `Error: key "${args.key}" not found in blackboard.`
                }
                return content
            }
        },
        {
            name: 'write_blackboard',
            description: 'Write or overwrite a file/key in the shared blackboard.',
            inputSchema: {
                type: 'object',
                properties: {
                    key: { type: 'string', description: 'The filename or key to write, e.g., "readme.md".' },
                    content: { type: 'string', description: 'The text content to store.' }
                },
                required: ['key', 'content']
            },
            async *execute(args: { key: string; content: string }, track: TrackPath): AsyncGenerator<Event, string, unknown> {
                blackboard.set(args.key, args.content)
                return `Successfully wrote to "${args.key}" (length: ${args.content.length}).`
            }
        },
        {
            name: 'list_blackboard',
            description: 'List all available files/keys currently stored in the blackboard.',
            inputSchema: {
                type: 'object',
                properties: {}
            },
            async *execute(args: any, track: TrackPath): AsyncGenerator<Event, string, unknown> {
                const keys = Array.from(blackboard.keys())
                if (keys.length === 0) {
                    return 'The blackboard is currently empty.'
                }
                return `Blackboard files:\n${keys.map(k => `- ${k}`).join('\n')}`
            }
        }
    ]
}