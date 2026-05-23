export class ReasonTagParser {
    private openTag: string
    private closeTag: string

    private buffer = ''
    private state: 'waiting' | 'reasoning' | 'done' = 'waiting'

    private reasoningAcc = ''
    private contentAcc = ''

    constructor(reasonTag: string) {
        this.openTag = `<${reasonTag}>`
        this.closeTag = `</${reasonTag}>`
    }
    
    feed(text: string): { reasoningDelta?: string; contentDelta?: string } {
        this.buffer += text
        let reasoningDelta = ''
        let contentDelta = ''

        while (this.buffer.length > 0) {
            if (this.state === 'waiting') {
                const trimmed = this.buffer.trimStart()
                const leadingWs = this.buffer.slice(0, this.buffer.length - trimmed.length)

                if (trimmed.length === 0) {
                    return this.pack(reasoningDelta, contentDelta)
                }

                if (trimmed.startsWith(this.openTag)) {
                    this.buffer = trimmed.slice(this.openTag.length)
                    this.state = 'reasoning'
                    continue
                }

                if (this.openTag.startsWith(trimmed)) {
                    return this.pack(reasoningDelta, contentDelta)
                }

                this.state = 'done'
                contentDelta += leadingWs + trimmed
                this.contentAcc += leadingWs + trimmed
                this.buffer = ''
                continue
            }

            if (this.state === 'reasoning') {
                const closeIdx = this.buffer.indexOf(this.closeTag)
                if (closeIdx >= 0) {
                    const r = this.buffer.slice(0, closeIdx)
                    reasoningDelta += r
                    this.reasoningAcc += r
                    this.buffer = this.buffer.slice(closeIdx + this.closeTag.length)
                    this.state = 'done'
                    continue
                }

                const safeLen = this.safeEmitLength(this.buffer, this.closeTag)
                if (safeLen > 0) {
                    const r = this.buffer.slice(0, safeLen)
                    reasoningDelta += r
                    this.reasoningAcc += r
                    this.buffer = this.buffer.slice(safeLen)
                }
                return this.pack(reasoningDelta, contentDelta)
            }

            contentDelta += this.buffer
            this.contentAcc += this.buffer
            this.buffer = ''
        }

        return this.pack(reasoningDelta, contentDelta)
    }

    end(): { reasoningDelta?: string; contentDelta?: string } {
        let reasoningDelta = ''
        let contentDelta = ''

        if (this.buffer.length > 0) {
            if (this.state === 'reasoning') {
                reasoningDelta = this.buffer
                this.reasoningAcc += this.buffer
            } else {
                contentDelta = this.buffer
                this.contentAcc += this.buffer
            }
            this.buffer = ''
        }
        this.state = 'done'
        return this.pack(reasoningDelta, contentDelta)
    }

    get reasoning(): string {
        return this.reasoningAcc
    }

    get content(): string {
        return this.contentAcc
    }

    private safeEmitLength(buffer: string, tag: string): number {
        const maxKeep = Math.min(buffer.length, tag.length - 1)
        for (let keep = maxKeep; keep > 0; keep--) {
            const tail = buffer.slice(buffer.length - keep)
            if (tag.startsWith(tail)) {
                return buffer.length - keep
            }
        }
        return buffer.length
    }

    private pack(r: string, c: string) {
        const out: { reasoningDelta?: string; contentDelta?: string } = {}
        if (r) out.reasoningDelta = r
        if (c) out.contentDelta = c
        return out
    }
}