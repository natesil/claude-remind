// Text written for Claude: how to use the add tool, and what has come due.

import type { Reminder } from '../types'
import { formatWhen } from './time'

export const addDescription = (zone: string) => `Create a reminder for the user. It surfaces in Claude Code when it comes due.

Give exactly one of:
- "in": a duration from now, e.g. "30s", "30m", "2h", "1h30m", "3d", "1w"
- "at": an exact time. Prefer "YYYY-MM-DD HH:MM" in the user's local time (${zone}); RFC3339 with offset also works.

Resolve natural language yourself from today's date: "end of the week" = Friday 9:00, "tomorrow" = tomorrow 9:00, "tonight" = today 18:00, "next week" = next Monday 9:00. Use "in" for "in N minutes/hours".

scope: "project" (default) for things about this codebase, "global" for anything else.

After creating it, tell the user the resolved time from the result in one short line.

Offering reminders: when the user mentions something they need to do at a later time, outside the current task ("I need to renew the cert by Friday", "I should check this after tomorrow's deploy"), offer once, in one short line at the end of your reply, to set a reminder. Don't create it until they say yes, and don't offer again if they ignore or decline it. Don't offer for things that happen within the current task ("after this test passes").`

/** Attached to the user's next prompt when reminders have come due. */
export function dueNote(reminders: Reminder[], zone: string): string {
  const lines = reminders.map(r => `- [${r.id}] ${r.body} (due ${formatWhen(r.due, zone)})`).join('\n')
  return (
    `<reminders>\nThese reminders the user set have come due:\n${lines}\n` +
    `Mention them in one short "BTW" line in your reply, then carry on with the request. ` +
    `If the user says one is handled, call the remind done tool; to push it later, the snooze tool.\n</reminders>`
  )
}

/** First line of a reminder, short enough to cost little in a note. */
function short(body: string): string {
  const line = body.split('\n')[0] ?? ''
  return line.length > 80 ? `${line.slice(0, 79)}…` : line
}

/** Attached to the user's next prompt when they closed reminders themselves. */
export function closedNote(closed: { r: Reminder; how: string }[]): string {
  const lines = closed.map(({ r, how }) => `- [${r.id}] ${short(r.body)} (${how})`).join('\n')
  return (
    `<reminders>\nThe user closed these reminders themselves since your last reply. ` +
    `They are no longer due: don't offer to mark them done or snooze them.\n${lines}\n</reminders>`
  )
}
