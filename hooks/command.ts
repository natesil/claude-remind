// The /remind command: reading what was typed and running it.

import { add, done, edit, list, snooze } from './actions'
import type { Ctx } from './actions'
import { formatWhen } from './time'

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

export async function runCommand(c: Ctx, line: string): Promise<string> {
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
