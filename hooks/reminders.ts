// Reminder files: reading, writing, and claiming them.
//
// Layout per scope:
//   <root>/reminders/<id>.md        pending
//   <root>/reminders/fired/<id>.md  fired, awaiting done/snooze
//   <root>/reminders/done/<id>.md   completed
//
// Global root:  ~/.claude          ($.env.get('HOME') ?? $.env.get('USERPROFILE'))
// Project root: <cwd>/.claude      ($.session.cwd())
//
// File format:
//   ---
//   id: 01JFX...
//   due: 2026-12-25T09:00:00-05:00
//   created: 2026-12-21T14:10:00-05:00
//   status: pending
//   ---
//   Message body.

import type { EngineInterface } from 'claude-code'

import type { Reminder, Scope } from '../types'

/** The .claude directory for a scope. */
export async function root($: EngineInterface, scope: Scope): Promise<string> {
  // TODO
  throw new Error('not implemented')
}

/** Parse a reminder file's text. */
export function parse(text: string, path: string, scope: Scope): Reminder {
  // TODO
  throw new Error('not implemented')
}

/** Serialize a reminder to file text. */
export function serialize(r: Reminder): string {
  // TODO
  throw new Error('not implemented')
}

/** Write a new reminder. */
export async function save($: EngineInterface, r: Reminder): Promise<void> {
  // TODO
}

/** Every pending reminder in both scopes. */
export async function loadPending($: EngineInterface): Promise<Reminder[]> {
  // TODO
  return []
}

/**
 * Move a pending reminder to fired/ so only one session fires it.
 * Returns false if another session got there first.
 */
export async function claim($: EngineInterface, r: Reminder): Promise<boolean> {
  // TODO: $.fs.rename
  return false
}
