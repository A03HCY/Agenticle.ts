export type McpMethod = 'stdio' | 'sse' | 'streamable_http'

export interface McpConfig {
    endpoint: string | string[]
    clientName?: string
    clientVersion?: string
    method?: 'auto' | McpMethod
}

export interface McpClient {
    initialize(): Promise<void>
    listTools(): Promise<any[]>
    callTool(toolName: string, argumentsData: Record<string, any>): Promise<string>
    close(): Promise<void>
}