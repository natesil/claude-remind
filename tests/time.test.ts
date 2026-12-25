import { expect, test } from 'claude-code/testing'

import { formatWhen, offsetIn, parseAt, parseDuration, pickZone, toLocalIso } from '../hooks/time'

const NY = 'America/New_York'
const utc = (iso: string) => Date.parse(iso)

test('durations', async () => {
  expect(parseDuration('10s')).toBe(10_000)
  expect(parseDuration('1m30s')).toBe(90_000)
  expect(parseDuration('30m')).toBe(30 * 60_000)
  expect(parseDuration('2h')).toBe(2 * 3_600_000)
  expect(parseDuration('1h30m')).toBe(90 * 60_000)
  expect(parseDuration('3d')).toBe(3 * 86_400_000)
  expect(parseDuration('1w')).toBe(7 * 86_400_000)
  expect(parseDuration('soon')).toBeNull()
  expect(parseDuration('0m')).toBeNull()
  expect(parseDuration('')).toBeNull()
})

test('RFC3339 times keep their offset', async () => {
  expect(parseAt('2026-12-25T09:00:00-05:00', 0, 'UTC')).toBe(utc('2026-12-25T14:00:00Z'))
  expect(parseAt('2026-12-25T09:00:00Z', 0, NY)).toBe(utc('2026-12-25T09:00:00Z'))
  expect(parseAt('2026-12-25T09:00:00-0500', 0, 'UTC')).toBe(utc('2026-12-25T14:00:00Z'))
})

test('local times are read in the user zone', async () => {
  expect(parseAt('2026-12-25 09:00', 0, NY)).toBe(utc('2026-12-25T14:00:00Z')) // EST
  expect(parseAt('2026-07-04 09:00', 0, NY)).toBe(utc('2026-07-04T13:00:00Z')) // EDT
  expect(parseAt('2026-12-25 09:00', 0, 'Asia/Kolkata')).toBe(utc('2026-12-25T03:30:00Z'))
  expect(parseAt('2026-12-25', 0, NY)).toBe(utc('2026-12-25T14:00:00Z'))
  expect(parseAt('2026-02-30 09:00', 0, NY)).toBeNull()
  expect(parseAt('2026-12-25 24:00', 0, NY)).toBeNull()
})

test('clock times roll to tomorrow once past', async () => {
  const now = utc('2026-12-21T19:00:00Z') // 2pm in New York
  expect(parseAt('17:00', now, NY)).toBe(utc('2026-12-21T22:00:00Z'))
  expect(parseAt('9am', now, NY)).toBe(utc('2026-12-22T14:00:00Z'))
  expect(parseAt('5:30pm', now, NY)).toBe(utc('2026-12-21T22:30:00Z'))
  expect(parseAt('12am', now, NY)).toBe(utc('2026-12-22T05:00:00Z'))
  expect(parseAt('9', now, NY)).toBeNull()
  expect(parseAt('25:00', now, NY)).toBeNull()
  expect(parseAt('next tuesday', now, NY)).toBeNull()
})

test('DST edges', async () => {
  // US spring forward 2026-03-08 02:00 -> 03:00
  expect(offsetIn(utc('2026-03-08T06:00:00Z'), NY)).toBe(-300)
  expect(offsetIn(utc('2026-03-08T08:00:00Z'), NY)).toBe(-240)
  expect(parseAt('2026-03-08 09:00', 0, NY)).toBe(utc('2026-03-08T13:00:00Z'))
})

test('local ISO and display', async () => {
  const ms = utc('2026-12-25T14:05:00Z')
  expect(toLocalIso(ms, NY)).toBe('2026-12-25T09:05:00-05:00')
  expect(toLocalIso(ms, 'UTC')).toBe('2026-12-25T14:05:00+00:00')
  expect(formatWhen('2026-12-25T09:05:00-05:00', NY)).toBe('Fri Dec 25, 9:05am')
  expect(formatWhen('2026-12-25T09:05:00-05:00', 'UTC')).toBe('Fri Dec 25, 2:05pm')
})

test('zone detection', async () => {
  expect(pickZone({ tz: 'Europe/Paris', localtime: '/usr/share/zoneinfo/America/New_York' })).toBe('Europe/Paris')
  expect(pickZone({ tz: ':Europe/Paris' })).toBe('Europe/Paris')
  expect(pickZone({ tz: 'garbage', localtime: '/var/db/timezone/zoneinfo/America/Chicago' })).toBe('America/Chicago')
  expect(pickZone({ timezoneFile: 'Asia/Tokyo\n' })).toBe('Asia/Tokyo')
  expect(pickZone({})).toBe('UTC')
})

test('local times may carry seconds', async () => {
  const now = Date.parse('2026-12-21T12:00:00Z')
  expect(parseAt('2026-12-25T09:00:00', now, 'America/New_York')).toBe(Date.parse('2026-12-25T09:00:00-05:00'))
  expect(parseAt('2026-12-25 09:00:75', now, 'America/New_York')).toBe(null)
})
