import RFB from '@novnc/novnc'
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'
import { Keyboard, X } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { openConsole, type Link, type Target } from './platform'

// X11-Codes für die Tasten, die kein Zeichen erzeugen.
const keys: Record<string, number> = { Enter: 0xff0d, Backspace: 0xff08, Tab: 0xff09, Escape: 0xff1b, ArrowLeft: 0xff51, ArrowUp: 0xff52, ArrowRight: 0xff53, ArrowDown: 0xff54, Delete: 0xffff }
const terminalKeys = [['Esc', '\x1b'], ['Tab', '\t'], ['Strg+C', '\x03'], ['↑', '\x1b[A'], ['↓', '\x1b[B'], ['←', '\x1b[D'], ['→', '\x1b[C']]
const encoder = new TextEncoder()
/** Das Format von Proxmox: "0:Länge:Daten" tippt, "1:Spalten:Zeilen:" meldet die Größe, "2" hält die Verbindung. */
const typed = (text: string) => `0:${encoder.encode(text).length}:${text}`

/** run ist ein Befehl, den das Terminal einmal nach dem Öffnen ausführt. */
export function Console({ target, title, run, onClose }: { target: Target; title: string; run?: string; onClose(): void }) {
  const pending = useRef(run)
  const dialog = useRef<HTMLDialogElement>(null)
  const screen = useRef<HTMLDivElement>(null)
  const hidden = useRef<HTMLTextAreaElement>(null)
  const send = useRef<(text: string) => void>(() => {})
  const vnc = useRef<RFB | null>(null)
  const [status, setStatus] = useState('Verbindet')
  const [attempt, setAttempt] = useState(0)
  const graphical = target.kind === 'qemu'

  useEffect(() => {
    dialog.current?.showModal()
    // Die Zurück-Taste am Handy wechselt die Auswahl, dann muss auch die Konsole zu.
    // Läuft ein Script, bleibt sie offen: Schließen würde es mittendrin abbrechen.
    const back = () => { if (!run) dialog.current?.close() }
    addEventListener('hashchange', back)
    return () => removeEventListener('hashchange', back)
  }, [])

  useEffect(() => {
    let link: Link | undefined
    let over = false
    const stop: (() => void)[] = []
    const ended = () => { if (!over) setStatus('Verbindung beendet') }
    setStatus('Verbindet')
    const box = screen.current!

    // noVNC erwartet etwas, das sich wie ein WebSocket verhält.
    const channel: any = { binaryType: 'arraybuffer', protocol: 'binary', readyState: 'connecting', onopen: null, onerror: null, onclose: null, send: (data: Uint8Array) => link?.send(data), close: () => link?.close() }
    // noVNC hängt sich erst nach einem Moment an. Was der Server vorher schickt, darf nicht verloren gehen.
    const early: ArrayBuffer[] = []
    let receive: ((event: { data: ArrayBuffer }) => void) | null = null
    Object.defineProperty(channel, 'onmessage', { enumerable: true, get: () => receive, set: (handler) => { receive = handler; if (handler) queueMicrotask(() => early.splice(0).forEach((data) => handler({ data }))) } })
    const terminal = graphical ? undefined : new Terminal({ fontFamily: 'Consolas, "Roboto Mono", monospace', fontSize: 14, cursorBlink: true })
    const fit = new FitAddon()
    if (terminal) {
      terminal.loadAddon(fit)
      terminal.open(box)
      fit.fit()
    }

    openConsole(target, (bytes) => {
      if (over) return
      if (!bytes.length) { channel.readyState = 'closed'; channel.onclose?.({ code: 1000, reason: '', wasClean: true }); return ended() }
      if (terminal) terminal.write(bytes)
      else if (receive && !early.length) receive({ data: bytes.buffer as ArrayBuffer })
      else early.push(bytes.buffer as ArrayBuffer)
    }).then((opened) => {
      if (over) return opened.close()
      link = opened
      setStatus('')
      if (terminal) {
        send.current = (text) => opened.send(encoder.encode(typed(text)))
        const resize = () => { fit.fit(); opened.send(encoder.encode(`1:${terminal.cols}:${terminal.rows}:`)) }
        resize()
        terminal.onData(send.current)
        // Nur beim ersten Mal, sonst startete "Neu verbinden" das Script noch einmal.
        if (pending.current) { send.current(`${pending.current}\r`); pending.current = undefined }
        const observer = new ResizeObserver(resize)
        observer.observe(box)
        const alive = setInterval(() => opened.send(encoder.encode('2')), 30_000)
        stop.push(() => { observer.disconnect(); clearInterval(alive) })
        terminal.focus()
      } else {
        channel.readyState = 'open'
        const rfb = new RFB(box, channel, { credentials: { password: opened.ticket } })
        rfb.scaleViewport = true
        rfb.addEventListener('securityfailure', () => setStatus('Proxmox hat die Anmeldung an der Konsole abgelehnt'))
        vnc.current = rfb
        stop.push(() => { try { rfb.disconnect() } catch { /* schon getrennt */ } })
      }
    }).catch((e) => { if (!over) setStatus(String(e)) })

    return () => {
      over = true
      stop.forEach((s) => s())
      link?.close()
      vnc.current = null
      terminal?.dispose()
      box.replaceChildren()
    }
  }, [target, graphical, attempt])

  // Am Handy gibt es keine Tastatur über dem Bild. Ein unsichtbares Feld öffnet sie und reicht die Eingaben weiter.
  function special(event: KeyboardEvent) {
    const code = keys[event.key]
    if (!code) return
    event.preventDefault()
    vnc.current?.sendKey(code, event.key)
  }
  function written(event: FormEvent<HTMLTextAreaElement>) {
    for (const char of event.currentTarget.value) {
      const code = char.codePointAt(0)!
      if (char === '\n') vnc.current?.sendKey(keys.Enter, 'Enter')
      else vnc.current?.sendKey(code < 0x100 ? code : 0x01000000 + code, '')
    }
    event.currentTarget.value = ''
  }

  return (
    <dialog ref={dialog} className="console" onClose={onClose} onCancel={(e) => e.preventDefault()} aria-label={title}>
      <div className="consolebar">
        <strong>{title}</strong>
        {graphical ? <>
          <button onClick={() => hidden.current?.focus()}><Keyboard size={16} aria-hidden />Tastatur</button>
          <button onClick={() => vnc.current?.sendCtrlAltDel()}>Strg+Alt+Entf</button>
        </> : terminalKeys.map(([label, sequence]) => <button key={label} onClick={() => send.current(sequence)}>{label}</button>)}
        <button className="close" aria-label="Konsole schließen" onClick={() => (!run || status || confirm('Terminal schließen? Läuft das Script noch, bricht es mittendrin ab.')) && dialog.current?.close()}><X size={18} aria-hidden /></button>
      </div>
      {status && <div className="consolestate" role="status">{status}{status !== 'Verbindet' && <button onClick={() => setAttempt((n) => n + 1)}>Neu verbinden</button>}</div>}
      <div className="screen" ref={screen} />
      {graphical && <textarea ref={hidden} className="hidden" aria-label="Eingabe für die Konsole" onKeyDown={special} onInput={written} autoCapitalize="none" autoCorrect="off" spellCheck={false} />}
    </dialog>
  )
}
