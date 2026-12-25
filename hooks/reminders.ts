// Reminder files: reading, writing, and moving them between states.
//
// Layout per scope (the folder is the source of truth for status):
//   <root>/reminders/<id>.md        pending
//   <root>/reminders/fired/<id>.md  fired: shown, awaiting done or snooze
//   <root>/reminders/done/<id>.md   completed
//
// Global root:  ~/.claude
// Project root: <project>/.claude
//
// The file name is the id; the one in the frontmatter is ignored. Only `due` is
// required, and one without an offset is read in the user's time zone.
//
// File format:
//   ---
//   id: mjf3k2-a9x1
//   due: 2026-12-25T09:00:00-05:00
//   created: 2026-12-21T14:10:00-05:00
//   status: pending
//   ---
//   Message body.

import type { Reminder, Scope, Status } from '../types'
import { parseDate, toLocalIso } from './time'

/** The file and environment access the store needs; the mod builds it from `$`. */
export type Io = {
  /** The user's IANA time zone; the sandbox itself runs in UTC */
  zone: string
  read: (path: string) => Promise<string>
  write: (path: string, text: string) => Promise<void>
  list: (path: string) => Promise<readonly { name: string; kind: string }[]>
  rename: (from: string, to: string) => Promise<void>
  /** Where the session started; a shell `cd` doesn't move it */
  projectRoot: () => Promise<string>
  /** The user's home directory */
  home: () => Promise<string | undefined>
}

const SCOPES: readonly Scope[] = ['project', 'global']

async function root(io: Io, scope: Scope): Promise<string> {
  if (scope === 'project') return `${await io.projectRoot()}/.claude`
  const home = await io.home()
  if (!home) throw new Error('cannot find home directory for global reminders')
  return `${home}/.claude`
}

async function dir(io: Io, scope: Scope, status: Status): Promise<string> {
  const base = `${await root(io, scope)}/reminders`
  return status === 'pending' ? base : `${base}/${status}`
}

async function pathOf(io: Io, r: Pick<Reminder, 'id' | 'scope' | 'status'>): Promise<string> {
  return `${await dir(io, r.scope, r.status)}/${r.id}.md`
}

export function newId(now: number): string {
  const rand = Math.random().toString(36).slice(2, 6).padEnd(4, '0')
  return `${now.toString(36)}-${rand}`
}

export function parse(text: string, from: { id: string; scope: Scope; zone: string }): Reminder {
  const match = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!match) throw new Error('missing frontmatter')

  const fields: Record<string, string> = {}
  for (const line of (match[1] ?? '').split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) fields[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }

  const { due: written = '', created = '', status = 'pending' } = fields
  const ms = parseDate(written, from.zone)
  if (ms === null) throw new Error('missing or invalid due')
  const due = /T.*(Z|[+-]\d{2}:?\d{2})$/i.test(written) ? written : toLocalIso(ms, from.zone)
  if (status !== 'pending' && status !== 'fired' && status !== 'done') throw new Error(`bad status: ${status}`)

  return { id: from.id, due, created, status, scope: from.scope, body: (match[2] ?? '').trim() }
}

export function serialize(r: Reminder): string {
  return `---\nid: ${r.id}\ndue: ${r.due}\ncreated: ${r.created}\nstatus: ${r.status}\n---\n${r.body}\n`
}

export async function save(io: Io, r: Reminder): Promise<void> {
  await io.write(await pathOf(io, r), serialize(r))
}

/** Every reminder with the given status, in both scopes, soonest first. */
export async function load(io: Io, status: Status): Promise<Reminder[]> {
  const out: Reminder[] = []
  const seen = new Set<string>()
  for (const scope of SCOPES) {
    const folder = await dir(io, scope, status)
    if (seen.has(folder)) continue // running in the home folder: both scopes are one
    seen.add(folder)
    let entries: readonly { name: string; kind: string }[] = []
    try {
      entries = await io.list(folder)
    } catch {
      continue // folder doesn't exist yet
    }
    const read = entries
      .filter(entry => entry.kind === 'file' && entry.name.endsWith('.md'))
      .map(async entry => {
        const id = entry.name.slice(0, -'.md'.length)
        const text = await io.read(`${folder}/${entry.name}`)
        return { ...parse(text, { id, scope, zone: io.zone }), status }
      })
    // Skip files we can't read or parse rather than breaking every check
    for (const r of await Promise.allSettled(read)) if (r.status === 'fulfilled') out.push(r.value)
  }
  return out.sort((a, b) => Date.parse(a.due) - Date.parse(b.due))
}

/** Reminders not yet done: the due ones, then the pending ones. */
export async function loadOpen(io: Io): Promise<Reminder[]> {
  return [...(await load(io, 'fired')), ...(await load(io, 'pending'))]
}

/** Find a reminder by id (or unique id prefix) that is pending or fired. */
export async function find(io: Io, id: string): Promise<Reminder | undefined> {
  if (!id) return undefined // an empty prefix would match any reminder
  const all = await loadOpen(io)
  const exact = all.find(r => r.id === id)
  if (exact) return exact
  const matches = all.filter(r => r.id.startsWith(id))
  return matches.length === 1 ? matches[0] : undefined
}

/** Move a reminder to another status, rewriting its file. */
async function move(io: Io, r: Reminder, status: Status): Promise<Reminder> {
  const from = await pathOf(io, r)
  const next: Reminder = { ...r, status }
  const to = await pathOf(io, next)
  await io.rename(from, to)
  await io.write(to, serialize(next))
  return next
}

/**
 * Move a pending reminder to fired/. The rename is one step, so when several
 * sessions race only one succeeds; the rest get null.
 */
export async function claim(io: Io, r: Reminder): Promise<Reminder | null> {
  try {
    return await move(io, r, 'fired')
  } catch {
    return null
  }
}

export async function complete(io: Io, r: Reminder): Promise<Reminder> {
  return move(io, r, 'done')
}

export async function reschedule(io: Io, r: Reminder, due: string): Promise<Reminder> {
  const next = { ...r, due }
  // Write the new time before the file is back among pending ones, or a check
  // running in between would see the old time and fire it again
  await save(io, next)
  return r.status === 'pending' ? next : move(io, next, 'pending')
}
