export type Role = 'system' | 'user' | 'assistant' | 'tool'

export interface ImageContent {
    type: 'image'
    image_url: {
        url: string
    }
}

export interface TextContent {
    type: 'text'
    text: string
}

export interface FileContent {
    type: 'file'
    file_data: {
        mimeType: string
        data: string
    }
}

export type MessageContentPart = TextContent | ImageContent | FileContent

export interface ToolCall {
    id: string;
    type: 'function'
    function: {
        name: string
        arguments: string
    }
}

export interface Message {
    role: Role
    name?: string
    content: string | MessageContentPart[]
    reasoning?: string
    tool_calls?: ToolCall[]
    tool_call_id?: string
}