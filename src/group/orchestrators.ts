import { Orchestrator, GroupState } from '../types/group.js'
import { Agent } from '../types/agent.js'


export class RoundRobinOrchestrator implements Orchestrator {
    next(state: GroupState, agents: Map<string, Agent>): Agent | null {
        const list = Array.from(agents.values())
        if (list.length === 0) return null
        const idx = state.turnCount % list.length
        return list[idx]
    }
}

export class SupervisorOrchestrator implements Orchestrator {
    constructor(public managerName: string) {}

    next(state: GroupState, agents: Map<string, Agent>): Agent | null {
        if (state.turnCount === 0) {
            const manager = agents.get(this.managerName)
            if (!manager) {
                throw new Error(`SupervisorOrchestrator: Manager "${this.managerName}" not found in group.`)
            }
            return manager
        }
        return null
    }
}
