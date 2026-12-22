import { expect, test } from 'claude-code/testing'

import { parse, serialize } from '../hooks/reminders'
import type { Reminder } from '../types'

const sample: Reminder = {
  id: 'r1',
  due: '2026-12-25T09:00:00-05:00',
  created: '2026-12-21T14:10:00-05:00',
  status: 'pending',
  scope: 'project',
  body: 'Check the ticket.',
  path: '/tmp/r1.md',
}

// Fails until parse/serialize are implemented.
test('frontmatter round-trips', async () => {
  expect(parse(serialize(sample), sample.path, sample.scope)).toEqual(sample)
})
