import { Event, TrackPath } from '../types/event.js'


export function genSafecode(): string {
    const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let s = ''
    for (let i = 0; i < 4; i++) s += chars.charAt(Math.floor(Math.random() * chars.length))
    return s
}

export function ev<T extends Event['eventType']>(
    eventType: T,
    track: TrackPath,
    rest: Omit<Extract<Event, { eventType: T }>, 'eventType' | 'track' | 'timestamp'>
): Extract<Event, { eventType: T }> {
    return {
        eventType,
        track,
        timestamp: Date.now(),
        ...rest
    } as Extract<Event, { eventType: T }>
}
