import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { Message, MessageContentPart } from '../types/message.js'


export function readContent(path: string, encoding: BufferEncoding = 'utf-8'): string {
    const abs = resolve(path)
    return readFileSync(abs, { encoding })
}

export function messagesAsOpenAI(msgs: Message[]): any[] {
    return msgs.map(msg => {
        const out: any = { role: msg.role }

        if (msg.name) out.name = msg.name
        if (msg.tool_call_id) out.tool_call_id = msg.tool_call_id
        if (msg.tool_calls && msg.tool_calls.length > 0) {
            out.tool_calls = msg.tool_calls
        }

        if (typeof msg.content === 'string') {
            out.content = msg.content
        } else if (Array.isArray(msg.content)) {
            out.content = msg.content.map(convertPart)
        } else {
            out.content = ''
        }

        return out
    })
}

function convertPart(part: MessageContentPart): any {
    if (part.type === 'text') {
        return { type: 'text', text: part.text }
    }
    if (part.type === 'image') {
        return { type: 'image_url', image_url: part.image_url }
    }
    const { mimeType, data } = part.file_data
    if (mimeType.startsWith('image/')) {
        return {
            type: 'image_url',
            image_url: { url: `data:${mimeType};base64,${data}` }
        }
    }
    if (mimeType.startsWith('text/') || mimeType === 'application/json') {
        return { type: 'text', text: data }
    }
    return {
        type: 'file',
        file: { file_data: `data:${mimeType};base64,${data}` }
    }
}