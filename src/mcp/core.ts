import { spawn, ChildProcessWithoutNullStreams } from 'node:child_process'
import readline from 'node:readline'
import axios, { AxiosInstance } from 'axios'
import { McpConfig, McpClient, McpMethod } from '../types/mcp.js'
import { Tool } from '../types/tool.js'
import { Event, TrackPath } from '../types/event.js'

import * as EventSourceModule from 'eventsource'
const EventSource = (EventSourceModule) as any

class StdioMcpClient implements McpClient {
    private process!: ChildProcessWithoutNullStreams
    private rl!: readline.Interface
    private nextId = 0
    private pendingRequests = new Map<number, { resolve: (val: any) => void; reject: (err: any) => void }>()
    private isRunning = true

    constructor(private command: string, private args: string[], private name: string, private version: string) {}

    async initialize(): Promise<void> {
        this.process = spawn(this.command, this.args, { shell: true })
        
        this.process.stderr.on('data', () => {})

        this.rl = readline.createInterface({
            input: this.process.stdout,
            terminal: false
        })

        this.rl.on('line', (line) => {
            if (!this.isRunning) return
            try {
                const json = JSON.parse(line)
                if (json.id !== undefined) {
                    const handler = this.pendingRequests.get(json.id)
                    if (handler) {
                        this.pendingRequests.delete(json.id)
                        if (json.error) {
                            handler.reject(new Error(json.error.message || 'JSON-RPC Error'))
                        } else {
                            handler.resolve(json.result)
                        }
                    }
                }
            } catch {}
        })

        await this.request('initialize', {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: this.name, version: this.version }
        })

        this.sendNotification('notifications/initialized')
    }

    private request(method: string, params: any): Promise<any> {
        return new Promise((resolve, reject) => {
            if (!this.isRunning) return reject(new Error('Stdio Client is not running'))
            const id = this.nextId++
            const payload = { jsonrpc: '2.0', id, method, params: params || {} }
            this.pendingRequests.set(id, { resolve, reject })
            this.process.stdin.write(JSON.stringify(payload) + '\n')
        })
    }

    private sendNotification(method: string, params?: any): void {
        if (!this.isRunning) return
        const payload = { jsonrpc: '2.0', method, params: params || {} }
        this.process.stdin.write(JSON.stringify(payload) + '\n')
    }

    async listTools(): Promise<any[]> {
        const res = await this.request('tools/list', {})
        return res?.tools || []
    }

    async callTool(toolName: string, argumentsData: Record<string, any>): Promise<string> {
        const res = await this.request('tools/call', {
            name: toolName,
            arguments: argumentsData
        })
        const contents = res?.content || []
        return contents
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text)
            .join('\n')
    }

    async close(): Promise<void> {
        this.isRunning = false
        this.rl.close()
        this.process.kill()
    }
}

export class StreamHttpMcpClient implements McpClient {
    private http: AxiosInstance
    private nextId = 0
    private sessionId: string | null = null
    private protocolVersion = '2025-05-16'
    constructor(private endpoint: string, private name: string, private version: string) {
        this.http = axios.create({
            headers: {
                'Content-Type': 'application/json',
                'Accept': 'application/json, text/event-stream',
                'MCP-Protocol-Version': this.protocolVersion
            }
        })
    }
    
    private updateSessionId(headers: any) {
        const sId = headers?.['mcp-session-id'] || headers?.['Mcp-Session-Id']
        if (sId && sId !== this.sessionId) {
            this.sessionId = sId
            this.http.defaults.headers.common['Mcp-Session-Id'] = sId
            console.log(`[Streamable HTTP] Session ID Established: ${sId}`)
        }
    }

    async initialize(): Promise<void> {
        const initReq = {
            jsonrpc: '2.0',
            id: this.nextId++,
            method: 'initialize',
            params: {
                protocolVersion: this.protocolVersion,
                capabilities: {},
                clientInfo: { name: this.name, version: this.version }
            }
        }

        console.log(`[Streamable HTTP] Sending initialize to ${this.endpoint}...`)
        
        const resp = await this.http.post(this.endpoint, initReq)
        this.updateSessionId(resp.headers)
        if (resp.data?.error) {
            throw new Error(`Initialize error: ${JSON.stringify(resp.data.error)}`)
        }

        console.log(`[Streamable HTTP] Sending initialized notification...`)

        const initNotification = await this.http.post(this.endpoint, {
            jsonrpc: '2.0',
            method: 'notifications/initialized'
        })
        this.updateSessionId(initNotification.headers)
        
        console.log(`[Streamable HTTP] Connection successfully initialized.`)
    }

    async listTools(): Promise<any[]> {
        const req = {
            jsonrpc: '2.0',
            id: this.nextId++,
            method: 'tools/list',
            params: {}
        }
        const resp = await this.http.post(this.endpoint, req)
        this.updateSessionId(resp.headers)
        const result = resp.data?.result || resp.data
        return result?.tools || []
    }

    async callTool(toolName: string, argumentsData: Record<string, any>): Promise<string> {
        const req = {
            jsonrpc: '2.0',
            id: this.nextId++,
            method: 'tools/call',
            params: { name: toolName, arguments: argumentsData }
        }
        console.log(`[Streamable HTTP] Calling tool "${toolName}"...`)
        
        const resp = await this.http.post(this.endpoint, req, {
            responseType: 'stream',
            validateStatus: () => true
        })

        this.updateSessionId(resp.headers)
        if (resp.status < 200 || resp.status >= 300) {
            throw new Error(`Tool call failed with status ${resp.status}`)
        }
        const contentTypeRaw = resp.headers['content-type']
        const contentType = typeof contentTypeRaw === 'string' ? contentTypeRaw : ''
        
        if (contentType.includes('text/event-stream')) {
            let collectedText: string[] = []
            let buffer = ''
            const stream = resp.data as NodeJS.ReadableStream
            for await (const rawChunk of stream) {
                buffer += rawChunk.toString('utf-8')
                const lines = buffer.split('\n')
                buffer = lines.pop() ?? ''
                for (const line of lines) {
                    const trimmed = line.trim()
                    if (!trimmed || !trimmed.startsWith('data:')) continue
                    try {
                        const json = JSON.parse(trimmed.slice(5).trim())
                        if (json.stream) continue
                        if (json.error) throw new Error(json.error.message)
                        
                        const contents = json.result?.content || []
                        for (const item of contents) {
                            if (item.type === 'text') {
                                collectedText.push(item.text)
                            }
                        }
                    } catch {}
                }
            }
            return collectedText.join('\n')
        } 
        
        else {
            const fileData = await readAllStream(resp.data)
            const json = JSON.parse(fileData)
            if (json.error) {
                throw new Error(json.error.message || JSON.stringify(json.error))
            }
            const contents = json.result?.content || []
            return contents
                .filter((c: any) => c.type === 'text')
                .map((c: any) => c.text)
                .join('\n')
        }
    }
    async close(): Promise<void> {
        if (this.sessionId) {
            try {
                await this.http.delete(this.endpoint)
                console.log(`[Streamable HTTP] Session ${this.sessionId} closed.`)
            } catch {}
        }
    }
}

class SseMcpClient implements McpClient {
    private es!: EventSource
    private http: AxiosInstance
    private nextId = 0
    private isRunning = true
    private sessionUrl: string | null = null
    private readyPromise: Promise<void>
    private resolveReady!: () => void
    private rejectReady!: (err: Error) => void

    private pendingRequests = new Map<number, { resolve: (val: any) => void; reject: (err: any) => void }>()

    constructor(private endpoint: string, private name: string, private version: string) {
        this.http = axios.create({
            headers: { 'Content-Type': 'application/json' }
        })
        
        this.readyPromise = new Promise((resolve, reject) => {
            this.resolveReady = resolve
            this.rejectReady = reject
        })
    }

    async initialize(): Promise<void> {
        console.log(`[SSE Client] Connecting to ${this.endpoint}...`)
        
        try {
            this.es = new EventSource(this.endpoint)
        } catch (e: any) {
            throw new Error(`Failed to create EventSource: ${e?.message || e}`)
        }

        this.es.addEventListener('endpoint', (e: any) => {
            if (!this.isRunning) return
            const data = e.data
            console.log(`[SSE Client] Received session endpoint: ${data}`)
            this.sessionUrl = this.resolveSessionUrl(data)
            this.resolveReady()
        })

        this.es.onmessage = (e: any) => {
            if (!this.isRunning) return
            try {
                const json = JSON.parse(e.data)
                if (json.id !== undefined) {
                    const handler = this.pendingRequests.get(json.id)
                    if (handler) {
                        this.pendingRequests.delete(json.id)
                        if (json.error) {
                            handler.reject(new Error(json.error.message || 'JSON-RPC Error'))
                        } else {
                            handler.resolve(json.result)
                        }
                    }
                }
            } catch (err) {}
        }

        this.es.onerror = (err: any) => {
            if (!this.isRunning) return
            const errMsg = `SSE connection to ${this.endpoint} failed. Please check your network or if the server is alive.`
            console.error(`[SSE Client Error]`, err)
            
            this.rejectReady(new Error(errMsg))
        }

        const timeout = setTimeout(() => {
            this.rejectReady(new Error(`Connection to ${this.endpoint} timed out after 15s`))
        }, 15000)

        try {
            await this.readyPromise
        } finally {
            clearTimeout(timeout)
        }

        console.log(`[SSE Client] Handshaking with session: ${this.sessionUrl}`)

        await this.request('initialize', {
            protocolVersion: '2024-11-05',
            capabilities: {},
            clientInfo: { name: this.name, version: this.version }
        })

        await this.sendNotification('notifications/initialized')
        console.log(`[SSE Client] Initialization complete!`)
    }

    private resolveSessionUrl(data: string): string {
        if (data.startsWith('http://') || data.startsWith('https://')) {
            return data
        }
        const parsed = new URL(this.endpoint)
        return `${parsed.origin}${data}`
    }

    private request(method: string, params: any): Promise<any> {
        return new Promise(async (resolve, reject) => {
            if (!this.isRunning) return reject(new Error('SSE Client is closed'))
            if (!this.sessionUrl) return reject(new Error('Session URL not ready'))

            const id = this.nextId++
            const payload = { jsonrpc: '2.0', id, method, params: params || {} }
            this.pendingRequests.set(id, { resolve, reject })

            try {
                await this.http.post(this.sessionUrl, payload)
            } catch (err: any) {
                this.pendingRequests.delete(id)
                reject(new Error(`HTTP POST to session failed: ${err?.message || err}`))
            }
        })
    }

    private async sendNotification(method: string, params?: any): Promise<void> {
        if (!this.isRunning || !this.sessionUrl) return
        const payload = { jsonrpc: '2.0', method, params: params || {} }
        try {
            await this.http.post(this.sessionUrl, payload)
        } catch (err: any) {
            console.warn(`[SSE Client] Failed to send notification ${method}:`, err?.message || err)
        }
    }

    async listTools(): Promise<any[]> {
        const res = await this.request('tools/list', {})
        return res?.tools || []
    }

    async callTool(toolName: string, argumentsData: Record<string, any>): Promise<string> {
        const res = await this.request('tools/call', {
            name: toolName,
            arguments: argumentsData
        })
        const contents = res?.content || []
        return contents
            .filter((c: any) => c.type === 'text')
            .map((c: any) => c.text)
            .join('\n')
    }

    async close(): Promise<void> {
        this.isRunning = false
        if (this.es) {
            this.es.close()
        }
        this.pendingRequests.clear()
    }
}

export class MCP {
    private client!: McpClient
    private isInitialized = false
    private initPromise?: Promise<void>
    constructor(private config: McpConfig) {
        const endpoint = config.endpoint
        const name = config.clientName ?? 'typescript-mcp-client'
        const version = config.clientVersion ?? '0.1.0'
        let method = config.method ?? 'auto'
        if (method === 'auto') {
            method = this.detectMethod(endpoint)
        }
        if (method === 'stdio') {
            let cmd = ''
            let args: string[] = []
            if (Array.isArray(endpoint)) {
                cmd = endpoint[0]
                args = endpoint.slice(1)
            } else {
                const parts = endpoint.split(' ')
                cmd = parts[0]
                args = parts.slice(1)
            }
            this.client = new StdioMcpClient(cmd, args, name, version)
        } else if (method === 'sse') {
            const url = Array.isArray(endpoint) ? endpoint.join(' ') : endpoint
            this.client = new SseMcpClient(url, name, version)
        } else {
            const url = Array.isArray(endpoint) ? endpoint.join(' ') : endpoint
            this.client = new StreamHttpMcpClient(url, name, version)
        }
    }
    private detectMethod(endpoint: string | string[]): McpMethod {
        if (Array.isArray(endpoint)) return 'stdio'
        if (endpoint.endsWith('/sse') || endpoint.includes('/sse?')) return 'sse'
        if (endpoint.startsWith('http')) return 'streamable_http'
        return 'stdio'
    }
    private async ensureInitialized(): Promise<void> {
        if (this.isInitialized) return
        if (!this.initPromise) {
            this.initPromise = this.client.initialize().then(() => {
                this.isInitialized = true
            })
        }
        return this.initPromise
    }
    async getTools(): Promise<Tool[]> {
        await this.ensureInitialized()
        const rawTools = await this.client.listTools()
        
        const self = this
        return rawTools.map((t: any) => {
            const toolName = t.name
            const description = t.description || `MCP Tool: ${toolName}`
            const inputSchema = t.inputSchema ?? { type: 'object', properties: {} }
            return {
                name: toolName,
                description,
                inputSchema,
                async *execute(args: any, track: TrackPath): AsyncGenerator<Event, string, unknown> {
                    const result = await self.client.callTool(toolName, args)
                    return result
                }
            }
        })
    }
    async close(): Promise<void> {
        await this.client.close()
    }
}

async function readAllStream(stream: NodeJS.ReadableStream): Promise<string> {
    let s = ''
    for await (const chunk of stream) {
        s += chunk.toString('utf-8')
    }
    return s
}