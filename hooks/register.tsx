// Wiring to Claude Code: the tools, /remind, the timer, the note to Claude and
// the row above the prompt. What they do lives in actions.ts.

import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Reminder } from '../types'
import { add, check, done, edit, list, snooze } from './actions'
import type { AddArgs, Ctx } from './actions'
import { runCommand } from './command'
import { addDescription, closedNote, dueNote } from './prompts'
import { load } from './reminders'
import { formatWhen, pickZone } from './time'

const CHECK_EVERY_MS = 10_000

/** Due reminders not yet closed, shown above the prompt. */
const due = atom({ plugin: 'remind', key: 'due' } as const, [] as Reminder[])

/** Ids Claude has already been told about this session. */
const told = new Set<string>()

/**
 * Reminders the user closed since Claude's last prompt (buttons, /remind,
 * another session, by hand), so Claude doesn't offer to close them again.
 * Claude's own tool calls are taken back out: it already knows.
 */
const closed = new Map<string, { r: Reminder; how: string }>()

/**
 * Built once in session.start from closures over that hook's `$`: the engine
 * requires `$.noun.method(...)` at each call site, so `$` can't be passed around.
 */
let ctx: Ctx | null = null

function need(): Ctx {
  if (!ctx) throw new Error('reminders are still starting up')
  return ctx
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

    await Promise.all([
      $.tool.register({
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
      }),
      $.tool.register({
        name: 'list',
        description: 'List the user\'s open reminders (pending and due), with ids.',
        isReadOnly: true,
        inputSchema: { type: 'object', properties: {} },
      }),
      $.tool.register({
        name: 'done',
        description: 'Mark a reminder as done by id. Use when the user says they handled a reminder.',
        inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
      }),
      $.tool.register({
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
      }),
      $.tool.register({
        name: 'snooze',
        description:
          'Put off a reminder that has already come due, by id. Give "in" (e.g. "1h") or "at" (e.g. "2026-12-25 09:00"); defaults to 1h. Fails on reminders that have not come due: use edit for those.',
        inputSchema: {
          type: 'object',
          properties: { id: { type: 'string' }, in: { type: 'string' }, at: { type: 'string' } },
          required: ['id'],
        },
      }),
      $.command.register({
        name: 'remind',
        description: 'Manage reminders: add, list, edit, done, snooze',
        argumentHint: 'add --in 2h message | list | edit <id> --at TIME | done <id> | snooze <id> --in 1h',
      }),
    ])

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
        told.delete(r.id) // a snoozed one is news again
        closed.delete(r.id) // and its snooze is old news
        $.ui.toast(`⏰ ${r.body}`, { timeoutMs: 10_000 })
        void $.ui.notify(r.body, { title: 'Reminder' }).catch(() => {})
      },
      closed: (r, how) => {
        closed.set(r.id, { r, how })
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
      const open = await load(c, 'fired').catch(() => [])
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
    guard(async () => {
      const r = await done(need(), String((e as { id?: unknown }).id ?? ''))
      closed.delete(r.id)
      return `Done: ${r.body}`
    }),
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
      const r = await snooze(c, String(args.id ?? ''), args)
      closed.delete(r.id)
      return `Snoozed until ${formatWhen(r.due, c.zone)}: ${r.body}`
    }),
  ).catch(($, e, next) => failed(next.error))

  on('command.run', { command: 'remind' }, async (_, e) => {
    const answer = await guard(() => runCommand(need(), e.args))
    return { text: answer.result }
  })

  // Catch anything that came due between timer ticks, and tell Claude, along
  // with anything the user closed themselves. Nothing is attached when nothing
  // changed. Context has to be attached on the way down, before next().
  on('prompt.submit', async ($, e, next) => {
    if (e.command) return next(e)

    if (ctx) await check(ctx).catch(() => {})
    const untold = (await read($, due)).filter(r => !told.has(r.id))
    const shut = [...closed.values()]
    closed.clear()
    if (!untold.length && !shut.length) return next(e)

    untold.forEach(r => told.add(r.id))
    const notes = [
      ...(untold.length ? [dueNote(untold, ctx?.zone ?? 'UTC')] : []),
      ...(shut.length ? [closedNote(shut)] : []),
    ]
    return next({ ...e, context: [...(e.context ?? []), ...notes] })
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
