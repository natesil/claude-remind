import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Reminder, Scope } from '../types'
import * as store from './reminders'
import { formatWhen, parseAt, parseDuration, pickZone, toLocalIso } from './time'

const CHECK_EVERY_MS = 10_000
const SNOOZE_DEFAULT = '1h'
/** Longest wait given to a one-off timer; the regular check covers the rest */
const MAX_TIMER_MS = 86_400_000

/** Reminders that came due this session, shown above the prompt. */
const due = atom({ plugin: 'remind', key: 'due' } as const, [] as Reminder[])

/** Ids Claude has already been told about this session. */
const told = new Set<string>()

/**
 * What the reminder logic needs from the engine. Built once in session.start
 * from closures over that hook's `$` (the engine requires `$` to be spelled
 * `$.noun.method(...)` at each call site, so it can't be passed around).
 */
type Ctx = store.Io & {
  now: () => Promise<number>
  /** Run fn once after ms; a timer for a reminder due before the next poll */
  after: (ms: number, fn: () => void) => void
  alert: (r: Reminder) => void
  getDue: () => Promise<Reminder[]>
  setDue: (fn: (list: Reminder[]) => Reminder[]) => Promise<void>
}

let ctx: Ctx | null = null

function need(): Ctx {
  if (!ctx) throw new Error('reminders are still starting up')
  return ctx
}

type AddArgs = { message?: unknown; at?: unknown; in?: unknown; scope?: unknown }

const addDescription = (zone: string) => `Create a reminder for the user. It surfaces in Claude Code when it comes due.

Give exactly one of:
- "in": a duration from now, e.g. "30s", "30m", "2h", "1h30m", "3d", "1w"
- "at": an exact time. Prefer "YYYY-MM-DD HH:MM" in the user's local time (${zone}); RFC3339 with offset also works.

Resolve natural language yourself from today's date: "end of the week" = Friday 9:00, "tomorrow" = tomorrow 9:00, "tonight" = today 18:00, "next week" = next Monday 9:00. Use "in" for "in N minutes/hours".

scope: "project" (default) for things about this codebase, "global" for anything else.

After creating it, tell the user the resolved time from the result in one short line.

Offering reminders: when the user mentions something they need to do at a later time, outside the current task ("I need to renew the cert by Friday", "I should check this after tomorrow's deploy"), offer once, in one short line at the end of your reply, to set a reminder. Don't create it until they say yes, and don't offer again if they ignore or decline it. Don't offer for things that happen within the current task ("after this test passes").`

type When = { in?: unknown; at?: unknown }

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

async function add(c: Ctx, args: AddArgs): Promise<Reminder> {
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
async function check(c: Ctx): Promise<void> {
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
    told.delete(fired.id) // a snoozed one is news again
    c.alert(fired)
    await c.setDue(list => [...list.filter(x => x.id !== fired.id), fired])
  }
}

async function done(c: Ctx, id: string): Promise<Reminder> {
  const r = await store.find(c, id)
  if (!r) throw new Error(`no open reminder with id ${id}`)
  const completed = await store.complete(c, r)
  await c.setDue(list => list.filter(x => x.id !== r.id))
  return completed
}

/** Put off a reminder that has already come due. */
async function snooze(c: Ctx, id: string, when: When): Promise<Reminder> {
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
async function edit(c: Ctx, id: string, changes: When & { message?: unknown }): Promise<string> {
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

async function list(c: Ctx): Promise<string> {
  const open = [...(await store.load(c, 'fired')), ...(await store.load(c, 'pending'))]
  return open.length ? open.map(r => describe(r, c.zone)).join('\n') : 'No reminders.'
}

/** Split a command line into words, keeping "quoted strings" together. */
function words(line: string): string[] {
  return [...line.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map(m => m[1] ?? m[2] ?? m[3] ?? '')
}

function flags(args: string[]): { opts: Record<string, string | true>; rest: string[] } {
  const opts: Record<string, string | true> = {}
  const rest: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? ''
    if (arg === '--global' || arg === '--project') {
      opts.scope = arg.slice(2)
    } else if (arg === '--in' || arg === '--at') {
      let value = args[++i] ?? ''
      // --at 2026-12-25 17:30, without quotes
      const time = args[i + 1] ?? ''
      if (arg === '--at' && /^\d{4}-\d{2}-\d{2}$/.test(value) && /^\d{1,2}:\d{2}$/.test(time)) {
        value += ` ${time}`
        i++
      }
      opts[arg.slice(2)] = value
    } else {
      rest.push(arg)
    }
  }
  return { opts, rest }
}

const USAGE = `Usage:
  /remind add --in 2h check CI
  /remind add --at "2026-12-25 09:00" [--global] renew domain
  /remind list
  /remind done <id>
  /remind edit <id> [--in 2h | --at TIME] [new message]
  /remind snooze <id> [--in 1h | --at TIME]   (once it has come due)`

async function runCommand(c: Ctx, line: string): Promise<string> {
  const [sub = 'list', ...args] = words(line)
  const { opts, rest } = flags(args)
  const str = (v: string | true | undefined) => (typeof v === 'string' ? v : undefined)

  switch (sub) {
    case 'add': {
      const r = await add(c, { message: rest.join(' '), in: str(opts.in), at: str(opts.at), scope: str(opts.scope) })
      return `Reminder set for ${formatWhen(r.due, c.zone)}: ${r.body}`
    }
    case 'list':
    case 'ls':
      return list(c)
    case 'done': {
      const r = await done(c, rest[0] ?? '')
      return `Done: ${r.body}`
    }
    case 'edit':
      return edit(c, rest[0] ?? '', { message: rest.slice(1).join(' '), in: str(opts.in), at: str(opts.at) })
    case 'snooze': {
      const r = await snooze(c, rest[0] ?? '', { in: str(opts.in), at: str(opts.at) })
      return `Snoozed until ${formatWhen(r.due, c.zone)}: ${r.body}`
    }
    default:
      return USAGE
  }
}

function text(t: string) {
  return { result: t, content: [{ type: 'text' as const, text: t }] }
}

function failed(err: unknown) {
  return text(`Error: ${err instanceof Error ? err.message : String(err)}`)
}

async function guard(fn: () => Promise<string>) {
  try {
    return text(await fn())
  } catch (err) {
    return failed(err)
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const zone = pickZone({
      tz: await $.env.get('TZ'),
      localtime: await $.fs
        .stat('/etc/localtime', { resolve: true })
        .then(stat => stat.realPath)
        .catch(() => undefined),
      timezoneFile: await $.fs.read('/etc/timezone').catch(() => undefined),
    })

    await $.tool.register({
      name: 'add',
      description: addDescription(zone),
      isDeferred: false,
      inputSchema: {
        type: 'object',
        properties: {
          message: { type: 'string', description: 'What to remind the user about' },
          in: { type: 'string', description: 'Duration from now, e.g. "2h"' },
          at: { type: 'string', description: 'Exact time, e.g. "2026-12-25 09:00"' },
          scope: { type: 'string', enum: ['project', 'global'] },
        },
        required: ['message'],
      },
    })
    await $.tool.register({
      name: 'list',
      description: 'List the user\'s open reminders (pending and due), with ids.',
      isReadOnly: true,
      inputSchema: { type: 'object', properties: {} },
    })
    await $.tool.register({
      name: 'done',
      description: 'Mark a reminder as done by id. Use when the user says they handled a reminder.',
      inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    })
    await $.tool.register({
      name: 'edit',
      description:
        'Change an open reminder by id: its time ("in" or "at"), its message, or both. Use to reschedule or correct a reminder, e.g. "I meant Thursday" or "make that 3pm". To put off one that has already come due, use snooze.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          message: { type: 'string', description: 'New text; leave out to keep the current text' },
          in: { type: 'string', description: 'New time as a duration from now, e.g. "2h"' },
          at: { type: 'string', description: 'New exact time, e.g. "2026-12-25 09:00"' },
        },
        required: ['id'],
      },
    })
    await $.tool.register({
      name: 'snooze',
      description:
        'Put off a reminder that has already come due, by id. Give "in" (e.g. "1h") or "at" (e.g. "2026-12-25 09:00"); defaults to 1h. Fails on reminders that have not come due: use edit for those.',
      inputSchema: {
        type: 'object',
        properties: { id: { type: 'string' }, in: { type: 'string' }, at: { type: 'string' } },
        required: ['id'],
      },
    })
    await $.command.register({
      name: 'remind',
      description: 'Manage reminders: add, list, edit, done, snooze',
      argumentHint: 'add --in 2h message | list | edit <id> --at TIME | done <id> | snooze <id> --in 1h',
    })

    const c: Ctx = {
      zone,
      read: path => $.fs.read(path),
      write: (path, text) => $.fs.write(path, text),
      list: path => $.fs.list(path),
      rename: (from, to) => $.fs.rename(from, to),
      projectRoot: () => $.session.root(),
      home: async () => (await $.env.get('HOME')) ?? (await $.env.get('USERPROFILE')),
      now: () => $.clock.now(),
      after: (ms, fn) => {
        $.clock.after(ms, fn)
      },
      alert: r => {
        $.ui.toast(`⏰ ${r.body}`, { timeoutMs: 10_000 })
        void $.ui.notify(r.body, { title: 'Reminder' }).catch(() => {})
      },
      getDue: () => read($, due),
      setDue: async fn => {
        await update($, due, fn)
      },
    }
    ctx = c

    // Bring back reminders that fired earlier but were never closed. Quietly:
    // they show in the row, with no toast and no mention by Claude.
    if (e.isInteractive) {
      const open = await store.load(c, 'fired').catch(() => [])
      open.forEach(r => told.add(r.id))
      if (open.length) await c.setDue(() => open)
    }

    await check(c).catch(() => {})
    $.clock.every(CHECK_EVERY_MS, () => void check(c).catch(() => {}))

    return next(e)
  })

  on('tool.run', { tool: 'mcp__remind__add' }, (_, e) =>
    guard(async () => {
      const c = need()
      const r = await add(c, e as AddArgs)
      return `Reminder ${r.id} set for ${formatWhen(r.due, c.zone)} (${r.due}), ${r.scope} scope: ${r.body}`
    }),
  ).catch(($, e, next) => failed(next.error))

  on('tool.run', { tool: 'mcp__remind__list' }, () => guard(() => list(need()))).catch(($, e, next) => failed(next.error))

  on('tool.run', { tool: 'mcp__remind__done' }, (_, e) =>
    guard(async () => `Done: ${(await done(need(), String((e as { id?: unknown }).id ?? ''))).body}`),
  ).catch(($, e, next) => failed(next.error))

  on('tool.run', { tool: 'mcp__remind__edit' }, (_, e) =>
    guard(() => {
      const args = e as { id?: unknown; message?: unknown; in?: unknown; at?: unknown }
      return edit(need(), String(args.id ?? ''), args)
    }),
  ).catch(($, e, next) => failed(next.error))

  on('tool.run', { tool: 'mcp__remind__snooze' }, (_, e) =>
    guard(async () => {
      const args = e as { id?: unknown; in?: unknown; at?: unknown }
      const c = need()
      const r = await snooze(c, String(args.id ?? ''), {
        in: typeof args.in === 'string' ? args.in : undefined,
        at: typeof args.at === 'string' ? args.at : undefined,
      })
      return `Snoozed until ${formatWhen(r.due, c.zone)}: ${r.body}`
    }),
  ).catch(($, e, next) => failed(next.error))

  on('command.run', { command: 'remind' }, async (_, e) => {
    try {
      return { text: await runCommand(need(), e.args) }
    } catch (err) {
      return { text: `Error: ${err instanceof Error ? err.message : String(err)}` }
    }
  })

  // Catch anything that came due between timer ticks, and tell Claude.
  // Context has to be attached on the way down, before next().
  on('prompt.submit', ($, e, next) => {
    if (e.command) return next(e)

    const withReminders = async () => {
      if (ctx) await check(ctx).catch(() => {})
      const untold = (await read($, due)).filter(r => !told.has(r.id))
      if (!untold.length) return e
      untold.forEach(r => told.add(r.id))

      const zone = ctx?.zone ?? 'UTC'
      const lines = untold.map(r => `- [${r.id}] ${r.body} (due ${formatWhen(r.due, zone)})`).join('\n')
      const note =
        `<reminders>\nThese reminders the user set have come due:\n${lines}\n` +
        `Mention them in one short "BTW" line in your reply, then carry on with the request. ` +
        `If the user says one is handled, call the remind done tool; to push it later, the snooze tool.\n</reminders>`
      return { ...e, context: [...(e.context ?? []), note] }
    }

    return withReminders().then(next)
  }).catch(($, e, next) => next(e)) // a failure here must never block the prompt

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const items = await read($, due)
    if (e.props.hasSurvey || !items.length) return next(e)

    const { Box, Button, Text } = $.ui.resolve(e)

    return (
      <Box flexDirection="column">
        {items.map(r => (
          <Box key={r.id} gap="sm">
            <Text>⏰ {r.body.split('\n')[0]}</Text>
            <Text dimColor>{formatWhen(r.due, ctx?.zone ?? 'UTC')}</Text>
            <Button key={`done-${r.id}`} label="Done" onPress={() => void done(need(), r.id).catch(() => {})} />
            <Button key={`snooze-${r.id}`} label="Snooze 1h" onPress={() => void snooze(need(), r.id, {}).catch(() => {})} />
            <Button
              key={`hide-${r.id}`}
              label="Hide"
              onPress={() => update($, due, list => list.filter(x => x.id !== r.id))}
            />
          </Box>
        ))}
      </Box>
    )
  })
}
