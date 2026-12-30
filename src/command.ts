/** Ein Script aus dem Katalog. Die Angaben stammen aus dem GitHub-Projekt, siehe build/scripts.cjs. */
export type Script = { path: string; name: string; tags: string[]; source?: string }

const SOURCE = 'https://raw.githubusercontent.com/community-scripts/ProxmoxVE/main'
/** In einfachen Anführungszeichen deutet die Shell nichts, nur das Zeichen selbst muss heraus. */
const quote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`

/** Baut den Befehl für die Shell. mode=generated ist der Modus des Projekts für vorab gewählte Einstellungen. Leere bleiben beim Standard des Scripts. */
export function command(script: Script, settings: Record<string, string> = {}) {
  const run = `bash -c "$(curl -fsSL ${SOURCE}/${script.path})"`
  if (!script.path.startsWith('ct/')) return run
  const chosen = Object.entries(settings).filter(([, value]) => value.trim()).map(([key, value]) => `${key}=${quote(value.trim())}`)
  return ['mode=generated', ...chosen, run].join(' ')
}
