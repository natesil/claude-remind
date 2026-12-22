import type { Register } from 'claude-code'

// import { atom, read, update } from 'claude-code'
// import * as reminders from './reminders'

// const due = atom({ plugin: 'remind', key: 'due' } as const, [])

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // TODO: register the tool Claude calls to create reminders, e.g.
    //   await $.tool.register({
    //     name: 'add',
    //     description: 'Create a reminder. Resolve natural times to an exact local date and time first.',
    //     inputSchema: { type: 'object', properties: { at: {...}, in: {...}, message: {...}, scope: {...} }, required: ['message'] },
    //     isDeferred: false,
    //   })
    //
    // TODO: register /remind
    //   await $.command.register({ name: 'remind', description: 'Manage reminders' })
    //
    // TODO: load pending reminders and arm a timer for the next one due
    //   ($.clock.after, or a $.clock.every poll so reminders other sessions add are picked up)

    return next(e)
  })

  // TODO: serve the tool
  //   on('tool.run', { tool: 'mcp__remind__add' }, async ($, e) => { ... })

  // TODO: answer /remind add|list|done|snooze
  //   on('command.run', { command: 'remind' }, async ($, e) => ({ text: '...' }))

  // TODO: when a reminder comes due: claim it, $.ui.toast it, add it to `due`

  // TODO: tell Claude about due reminders, e.g. a prompt.compose section
  //   on('prompt.compose', async ($, e, next) => { ... })

  // TODO: show due reminders above the prompt with Done / Snooze buttons
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    return next(e)
  })
}
