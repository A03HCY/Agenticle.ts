import { ModelCapability } from '../types/llm.js'

const capabilitiesRegistry: Map<string, ModelCapability> = new Map()

const defaultCapabilities: ModelCapability[] = [
    { id: 'deepseek-chat', supportsThinking: false, supportsTools: true, supportsVision: false },
    { id: 'deepseek-reasoner', supportsThinking: true, supportsTools: true, supportsVision: false },
]

for (const cap of defaultCapabilities) {
    capabilitiesRegistry.set(cap.id, cap)
}

export function getModelCapability(modelId: string): ModelCapability {
    const found = capabilitiesRegistry.get(modelId)
    if (found) return found

    const lower = modelId.toLowerCase()
    const supportsThinking = lower.includes('thinking') || lower.includes('reasoner')
    const supportsTools = true
    const supportsVision = lower.includes('vision') || lower.includes('vl')

    return {
        id: modelId,
        supportsThinking,
        supportsTools,
        supportsVision
    }
}

export function registerModelCapability(capability: ModelCapability) {
    capabilitiesRegistry.set(capability.id, capability)
}
