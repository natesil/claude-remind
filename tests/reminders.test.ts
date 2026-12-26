import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { find, load, parse, serialize } from '../hooks/reminders'
import type { Io } from '../hooks/reminders'
import type { Reminder } from '../types'

const sample: Reminder = {
  id: 'r1',
  due: '2026-12-25T09:00:00-05:00',
  created: '2026-12-21T14:10:00-05:00',
  status: 'pending',
  scope: 'project',
  body: 'Check the ticket.\n\nIt has two lines.',
}

const FROM = { id: 'r1', scope: 'project', zone: 'UTC' } as const

test('frontmatter round-trips', async () => {
  expect(parse(serialize(sample), FROM)).toEqual(sample)
})

test('bad files are rejected', async () => {
  expect(() => parse('no frontmatter', FROM)).toThrow()
  expect(() => parse('---\nid: x\n---\nbody', FROM)).toThrow()
  expect(() => parse('---\nid: x\ndue: whenever\n---\n', FROM)).toThrow()
})

/** An in-memory filesystem, a mocked clock and the engine calls a session would answer. */
function world(on: On, base: string, tz = 'UTC') {
  const files = new Map<string, string>()
  const missing = (path: string) => Object.assign(new Error(`ENOENT: ${path}`), { code: 'ENOENT' })

  on('fs.read', (_, e) => {
    const text = files.get(e.path)
    if (text === undefined) throw missing(e.path)
    return { value: text }
  })
  on('fs.write', (_, e) => {
    files.set(e.path, e.text)
    return { value: undefined }
  })
  on('fs.rename', (_, e) => {
    const text = files.get(e.from)
    if (text === undefined) throw missing(e.from)
    files.delete(e.from)
    files.set(e.to, text)
    return { value: undefined }
  })
  on('fs.list', (_, e) => {
    const prefix = `${e.path}/`
    const names = new Map<string, 'file' | 'dir'>()
    for (const path of files.keys()) {
      if (!path.startsWith(prefix)) continue
      const [name = '', ...rest] = path.slice(prefix.length).split('/')
      names.set(name, rest.length ? 'dir' : 'file')
    }
    if (!names.size) throw missing(e.path)
    return { value: [...names].map(([name, kind]) => ({ name, kind, size: 0, mtimeMs: 0, isLink: false })) }
  })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__remind__${e.name}` } }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.notify', () => ({ value: { isSent: false, reason: 'no-channel' } as const }))

  const clock = mock.clock(on, { now: START })
  mock.env(on, { HOME: `${base}/home`, TZ: tz })
  on('session.root', () => ({ value: `${base}/project` }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))

  return { files, clock }
}

const START = Date.parse('2026-12-21T12:00:00Z')
const PRESENTATION = { isFullscreen: false, columns: 100 }
const COMPOSER = { kind: 'composer' } as const
const ROW_PROPS = {
  hasSurvey: false,
  isCollapsed: false,
  isWorking: false,
  maxRows: 5,
  bodyColumns: 100,
  scroll: { offset: 0, bodyRows: 20 },
  view: {},
}

test('add, fire, tell Claude, done', async ($, on) => {
  const base = '/test'
  const { files, clock } = world(on, base, 'America/New_York')
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  await $.session.start({ cwd: `${base}/project`, surface: 'terminal', isInteractive: true })

  const remind = (args: string) => $.command.run({ command: 'remind', args, origin: COMPOSER, presentation: PRESENTATION })
  const tool = async (input: Record<string, unknown>) => JSON.stringify(await $.tool.call(input as never))

  // Claude creates a project reminder
  const added = await tool({ tool: 'mcp__remind__add', message: 'Check CI', in: '2h' })
  const id = added.match(/Reminder (\S+) set/)?.[1] ?? ''
  expect(id).not.toBe('')
  expect(files.get(`${base}/project/.claude/reminders/${id}.md`)).toContain('Check CI')

  // A global one via the slash command
  const cmd = await remind('add --in 3d --global "Renew domain"')
  expect(cmd.text).toContain('Renew domain')
  expect([...files.keys()].some(p => p.startsWith(`${base}/home/.claude/reminders/`))).toBe(true)

  let listed = await remind('list')
  expect(listed.text).toContain('Check CI')
  expect(listed.text).toContain('(global)')
  expect(listed.text).not.toContain('[due]')

  // An hour in: nothing has fired
  await clock.advance(60 * 60_000)
  expect((await remind('list')).text).not.toContain('[due]')

  // Past due: the timer fires it
  await clock.advance(61 * 60_000)
  listed = await remind('list')
  expect(listed.text).toContain('[due]')
  expect(files.has(`${base}/project/.claude/reminders/fired/${id}.md`)).toBe(true)

  // The next prompt tells Claude, once
  const first = JSON.stringify(await $.prompt.submit({ text: 'hello', origin: COMPOSER, wait: true } as never))
  expect(first).toContain('Check CI')
  const second = JSON.stringify(await $.prompt.submit({ text: 'again', origin: COMPOSER, wait: true } as never))
  expect(second).not.toContain('Check CI')

  // Done closes it
  expect(await tool({ tool: 'mcp__remind__done', id })).toContain('Done: Check CI')
  listed = await remind('list')
  expect(listed.text).not.toContain('Check CI')
  expect(listed.text).toContain('Renew domain')
  expect(files.get(`${base}/project/.claude/reminders/done/${id}.md`)).toContain('status: done')

  // Snooze refuses a reminder that hasn't come due
  const globalId = listed.text?.split(/\s+/)[0] ?? ''
  const globalFile = `${base}/home/.claude/reminders/${globalId}.md`
  const before = files.get(globalFile)
  expect((await remind(`snooze ${globalId} --in 1w`)).text).toContain('use edit')
  expect(files.get(globalFile)).toBe(before)

  // Edit reschedules it, earlier or later, and keeps the message
  expect(await tool({ tool: 'mcp__remind__edit', id: globalId, at: '2026-12-21 10:00' })).toContain('Rescheduled to')
  expect(files.get(globalFile)).toContain('due: 2026-12-21T10:00:00-05:00')
  expect(files.get(globalFile)).toContain('Renew domain')

  // Edit changes the message and keeps the time
  expect((await remind(`edit ${globalId} Renew both domains`)).text).toBe('Updated: Renew both domains')
  expect(files.get(globalFile)).toContain('due: 2026-12-21T10:00:00-05:00')

  // Edit needs something to change, and a time it can read
  expect((await remind(`edit ${globalId}`)).text).toContain('Error')
  expect((await remind(`edit ${globalId} --at whenever`)).text).toContain("can't read time")

  // Once due, a new message leaves it due, and snooze works
  await clock.advance(60 * 60_000)
  const firedFile = `${base}/home/.claude/reminders/fired/${globalId}.md`
  await remind(`edit ${globalId} Renew all domains`)
  expect(files.get(firedFile)).toContain('Renew all domains')
  expect((await remind(`snooze ${globalId} --in 10m`)).text).toContain('Snoozed until')
  expect(files.has(firedFile)).toBe(false)
  expect(files.get(globalFile)).toContain('status: pending')

  // When it comes due again, Claude is told again
  await clock.advance(11 * 60_000)
  const again = JSON.stringify(await $.prompt.submit({ text: 'hi', origin: COMPOSER, wait: true } as never))
  expect(again).toContain('Renew all domains')

  // A command without an id never picks one for you
  expect((await remind('done')).text).toContain('Error')
  expect(files.has(firedFile)).toBe(true)

  // Far-off reminders are fine
  expect((await remind('add --in 52w Renew licence')).text).toContain('Reminder set')
})

/** A store holding one project reminder, mine.md. */
function oneFile(text: string, { root = '/p', zone = 'UTC' } = {}): Io {
  return {
    zone,
    projectRoot: async () => root,
    home: async () => '/h',
    list: async path => {
      if (path !== `${root}/.claude/reminders`) throw new Error('ENOENT')
      return [{ name: 'mine.md', kind: 'file' }]
    },
    read: async () => text,
    write: async () => {},
    rename: async () => {},
  }
}

test('the file name is the id, whatever the frontmatter says', async () => {
  const io = oneFile(serialize({ ...sample, id: '../../elsewhere' }))
  expect((await load(io, 'pending')).map(r => r.id)).toEqual(['mine'])
  expect(await find(io, '')).toBeUndefined()
})

test('in the home folder, project and global reminders are the same files, listed once', async () => {
  const io = oneFile(serialize(sample), { root: '/h' })
  expect((await load(io, 'pending')).map(r => r.id)).toEqual(['mine'])
  expect((await find(io, 'mi'))?.id).toBe('mine')
})

test('hand-written files: local times and no id', async () => {
  const io = oneFile('---\ndue: 2026-12-25 09:00\n---\nCall the bank\n', { zone: 'America/New_York' })
  const [r] = await load(io, 'pending')
  expect(r?.id).toBe('mine')
  expect(r?.due).toBe('2026-12-25T09:00:00-05:00')
})

test('command input: unquoted date and time, and times too far off', async ($, on) => {
  const { files } = world(on, '/cmd', 'America/New_York')
  await $.session.start({ cwd: '/cmd/project', surface: 'terminal', isInteractive: true })
  const remind = (args: string) => $.command.run({ command: 'remind', args, origin: COMPOSER, presentation: PRESENTATION })

  expect((await remind('add --at 2026-12-25 17:30 call the bank')).text).toBe(
    'Reminder set for Fri Dec 25, 5:30pm: call the bank',
  )
  const count = files.size
  expect((await remind('add --in 500000w someday')).text).toContain('too far')
  expect(files.size).toBe(count)
})

for (const surface of ['terminal', 'desktop'] as const) {
  test(`the row above the prompt shows due reminders and Done clears them (${surface})`, async ($, on) => {
    const base = '/ui'
    const { files, clock } = world(on, base)
    await $.session.start({ cwd: `${base}/project`, surface, isInteractive: true })

    const added = JSON.stringify(await $.tool.call({ tool: 'mcp__remind__add', message: 'Stretch', in: '30m' } as never))
    const id = added.match(/Reminder (\S+) set/)?.[1] ?? ''
    const mount = () => $.ui.mount({ plugin: 'remind', surface, component: 'AbovePrompt', props: ROW_PROPS })

    let ui = await mount()
    expect(await ui.find({ key: `done-${id}` })).toBeUndefined()
    await ui.unmount()

    await clock.advance(31 * 60_000)
    ui = await mount()
    expect(await ui.find({ key: `done-${id}` })).toBeDefined()
    await ui.press({ key: `done-${id}` })
    expect(files.has(`${base}/project/.claude/reminders/done/${id}.md`)).toBe(true)
    expect(await ui.find({ key: `done-${id}` })).toBeUndefined()
    await ui.unmount()
  })

  test(`unfinished reminders come back, and go when closed elsewhere (${surface})`, async ($, on) => {
    const base = '/back'
    const { files, clock } = world(on, base)
    const path = `${base}/project/.claude/reminders/fired/r1.md`
    files.set(path, serialize({ ...sample, status: 'fired' }))
    await $.session.start({ cwd: `${base}/project`, surface, isInteractive: true })

    const mount = () => $.ui.mount({ plugin: 'remind', surface, component: 'AbovePrompt', props: ROW_PROPS })
    let ui = await mount()
    expect(await ui.find({ key: 'done-r1' })).toBeDefined()
    await ui.unmount()

    files.delete(path)
    await clock.advance(11_000)
    ui = await mount()
    expect(await ui.find({ key: 'done-r1' })).toBeUndefined()
    await ui.unmount()
  })
}

test('Claude hears once about reminders the user closed, and not about its own', async ($, on) => {
  const base = '/closed'
  const { files, clock } = world(on, base)
  on('prompt.submit', (_, e) => ({ text: e.text, context: e.context }))
  await $.session.start({ cwd: `${base}/project`, surface: 'terminal', isInteractive: true })

  const tool = async (input: Record<string, unknown>) => JSON.stringify(await $.tool.call(input as never))
  const prompt = async (text: string) => JSON.stringify(await $.prompt.submit({ text, origin: COMPOSER, wait: true } as never))
  const idOf = (added: string) => added.match(/Reminder (\S+) set/)?.[1] ?? ''

  const mine = idOf(await tool({ tool: 'mcp__remind__add', message: 'Stretch', in: '30m' }))
  const claudes = idOf(await tool({ tool: 'mcp__remind__add', message: 'Water plants', in: '30m' }))
  const elsewhere = idOf(await tool({ tool: 'mcp__remind__add', message: 'Call back', in: '30m' }))
  await clock.advance(31 * 60_000)
  expect(await prompt('hi')).toContain('have come due')

  // Nothing changed: nothing attached
  expect(await prompt('quiet')).not.toContain('<reminders>')

  // The user presses Done; Claude closes another itself; a third goes by hand
  const ui = await $.ui.mount({ plugin: 'remind', surface: 'terminal', component: 'AbovePrompt', props: ROW_PROPS })
  await ui.press({ key: `done-${mine}` })
  await ui.unmount()
  await tool({ tool: 'mcp__remind__done', id: claudes })
  files.delete(`${base}/project/.claude/reminders/fired/${elsewhere}.md`)
  await clock.advance(11_000)

  const next = await prompt('next')
  expect(next).toContain('closed these reminders themselves')
  expect(next).toContain(`[${mine}] Stretch (done)`)
  expect(next).toContain(`[${elsewhere}] Call back (closed in another session or by hand)`)
  expect(next).not.toContain('Water plants')

  // Told once
  expect(await prompt('after')).not.toContain('<reminders>')
})
