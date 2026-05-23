import { ToolDefinition } from '../types/tool.js'


export const RESPOND_TASK_TOOL_NAME = 'respond_task'

export const respondTaskDef: ToolDefinition = {
    name: RESPOND_TASK_TOOL_NAME,
    description:
        'You MUST call this tool to end your task. ' +
        'The "content" you provide will be returned to your caller (upper agent or user). ' +
        'Do not call any other tool together with this one.',
    inputSchema: {
        type: 'object',
        properties: {
            content: {
                type: 'string',
                description: 'Your final response/message to the caller.'
            }
        },
        required: ['content']
    }
}
