declare module '@novnc/novnc' {
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, channel: object, options?: { credentials?: { password: string } })
    scaleViewport: boolean
    sendKey(keysym: number, code: string, down?: boolean): void
    sendCtrlAltDel(): void
    disconnect(): void
  }
}
