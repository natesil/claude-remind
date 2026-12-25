// What can be done with reminders: add, fire, finish, put off, change, list.
// Shared by Claude's tools, the /remind command, the timers and the buttons.

import type { Reminder, Scope } from '../types'
import * as store from './reminders'
import { formatWhen, parseAt, parseDuration, toLocalIso } from './time'

const SNOOZE_DEFAULT = '1h'
/** Longest wait given to a one-off timer; the regular check covers the rest */
const MAX_TIMER_MS = 86_400_000

/** What the actions need from the engine; register.tsx builds it from `$`. */
export type Ctx = store.Io & {
  now: () => Promise<number>
  /** Run fn once after ms; a timer for a reminder due before the next poll */
  after: (ms: number, fn: () => void) => void
  alert: (r: Reminder) => void
  getDue: () => Promise<Reminder[]>
  setDue: (fn: (list: Reminder[]) => Reminder[]) => Promise<void>
}

export type AddArgs = { message?: unknown; at?: unknown; in?: unknown; scope?: unknown }

export type When = { in?: unknown; at?: unknown }

/** Years past this don't fit the four digits a reminder file's date has */
const LATEST = Date.UTC(9999, 0, 1)

/** The time "in" or "at" asks for, or null if neither was given. */
function resolveDue(when: When, now: number, zone: string): number | null {
  const ms = readWhen(when, now, zone)
  if (ms !== null && ms > LATEST) throw new Error('that time is too far off')
  return ms
}

function readWhen(when: When, now: number, zone: string): number | null {
  if (typeof when.in === 'string' && when.in.trim()) {
    const ms = parseDuration(when.in)
    if (ms === null) throw new Error(`can't read duration "${when.in}" (try 30s, 30m, 2h, 3d)`)
    return now + ms
  }
  if (typeof when.at === 'string' && when.at.trim()) {
    const ms = parseAt(when.at, now, zone)
    if (ms === null) throw new Error(`can't read time "${when.at}" (try "2026-12-25 09:00")`)
    return ms
  }
  return null
}

/** Fire on time rather than at the next regular check; also covers a time already past. */
function arm(c: Ctx, dueMs: number, now: number): void {
  const wait = Math.max(0, dueMs - now) + 250
  if (wait <= MAX_TIMER_MS) c.after(wait, () => void check(c).catch(() => {}))
}

export async function add(c: Ctx, args: AddArgs): Promise<Reminder> {
  const message = typeof args.message === 'string' ? args.message.trim() : ''
  if (!message) throw new Error('message is required')

  const now = await c.now()
  const dueMs = resolveDue(args, now, c.zone)
  if (dueMs === null) throw new Error('give "in" or "at"')

  const scope: Scope = args.scope === 'global' ? 'global' : 'project'
  const reminder: Reminder = {
    id: store.newId(now),
    due: toLocalIso(dueMs, c.zone),
    created: toLocalIso(now, c.zone),
    status: 'pending',
    scope,
    body: message,
  }
  await store.save(c, reminder)
  arm(c, dueMs, now)
  return reminder
}

/** Fire every pending reminder that has come due, and drop rows closed elsewhere. */
export async function check(c: Ctx): Promise<void> {
  // Rows whose file is gone were finished in another session or by hand. Take
  // the rows before the files, so one fired in between isn't mistaken for gone.
  const shown = await c.getDue()
  if (shown.length) {
    const open = new Set((await store.load(c, 'fired')).map(r => r.id))
    const gone = new Set(shown.filter(r => !open.has(r.id)).map(r => r.id))
    if (gone.size) await c.setDue(list => list.filter(r => !gone.has(r.id)))
  }

  const now = await c.now()
  const pending = await store.load(c, 'pending')
  for (const r of pending) {
    if (Date.parse(r.due) > now) break // sorted soonest first
    const fired = await store.claim(c, r)
    if (!fired) continue // another session got it
    c.alert(fired)
    await c.setDue(list => [...list.filter(x => x.id !== fired.id), fired])
  }
}

export async function done(c: Ctx, id: string): Promise<Reminder> {
  const r = await store.find(c, id)
  if (!r) throw new Error(`no open reminder with id ${id}`)
  const completed = await store.complete(c, r)
  await c.setDue(list => list.filter(x => x.id !== r.id))
  return completed
}

/** Put off a reminder that has already come due. */
export async function snooze(c: Ctx, id: string, when: When): Promise<Reminder> {
  const r = await store.find(c, id)
  if (!r) throw new Error(`no open reminder with id ${id}`)
  if (r.status !== 'fired') throw new Error(`${r.id} hasn't come due yet; use edit to change its time`)
  const dueMs = resolveDue(when.in || when.at ? when : { in: SNOOZE_DEFAULT }, await c.now(), c.zone)
  if (dueMs === null) throw new Error(`can't read snooze time`)
  const next = await store.reschedule(c, r, toLocalIso(dueMs, c.zone))
  await c.setDue(list => list.filter(x => x.id !== r.id))
  arm(c, dueMs, await c.now())
  return next
}

/** Change the time, the message, or both. Returns what to tell the user. */
export async function edit(c: Ctx, id: string, changes: When & { message?: unknown }): Promise<string> {
  const r = await store.find(c, id)
  if (!r) throw new Error(`no open reminder with id ${id}`)
  const dueMs = resolveDue(changes, await c.now(), c.zone)
  const message = typeof changes.message === 'string' ? changes.message.trim() : ''
  if (dueMs === null && !message) throw new Error('give a new time ("in" or "at"), a new message, or both')

  const edited = message ? { ...r, body: message } : r
  if (dueMs === null) {
    // Only the wording changed: a reminder that is showing stays showing
    await store.save(c, edited)
    await c.setDue(list => list.map(x => (x.id === r.id ? edited : x)))
    return `Updated: ${edited.body}`
  }
  const next = await store.reschedule(c, edited, toLocalIso(dueMs, c.zone))
  await c.setDue(list => list.filter(x => x.id !== r.id))
  arm(c, dueMs, await c.now())
  return `Rescheduled to ${formatWhen(next.due, c.zone)}: ${next.body}`
}

function describe(r: Reminder, zone: string): string {
  const scope = r.scope === 'global' ? ' (global)' : ''
  const state = r.status === 'fired' ? ' [due]' : ''
  return `${r.id}  ${formatWhen(r.due, zone)}${scope}${state}  ${r.body}`
}

export async function list(c: Ctx): Promise<string> {
  const open = [...(await store.load(c, 'fired')), ...(await store.load(c, 'pending'))]
  return open.length ? open.map(r => describe(r, c.zone)).join('\n') : 'No reminders.'
}
