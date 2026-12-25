// Turning --in / --at values into timestamps, and timestamps into text.
//
// The mod's sandbox runs in UTC, so local time is never taken from Date's
// local methods: every conversion names the user's IANA time zone and goes
// through Intl, which carries the time zone database.

const UNITS: Record<string, number> = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1_000 }

/** "30s", "90m", "2h", "1h30m", "3d", "1w" -> milliseconds, or null if not a duration. */
export function parseDuration(s: string): number | null {
  const text = s.trim().toLowerCase().replace(/\s+/g, '')
  if (!/^(\d+[wdhms])+$/.test(text)) return null

  let ms = 0
  for (const [, n, unit] of text.matchAll(/(\d+)([wdhms])/g)) {
    ms += Number(n) * (UNITS[unit as string] ?? 0)
  }
  return ms > 0 ? ms : null
}

/** Whether a name is a time zone Intl knows. */
export function isZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone })
    return true
  } catch {
    return false
  }
}

/**
 * The IANA zone from what the system offers: the TZ variable, then where
 * /etc/localtime links (".../zoneinfo/America/New_York"), then /etc/timezone.
 */
export function pickZone(candidates: { tz?: string; localtime?: string; timezoneFile?: string }): string {
  const fromTz = candidates.tz?.replace(/^:/, '').trim()
  if (fromTz && isZone(fromTz)) return fromTz

  const fromLink = candidates.localtime?.match(/zoneinfo\/(.+)$/)?.[1]
  if (fromLink && isZone(fromLink)) return fromLink

  const fromFile = candidates.timezoneFile?.trim()
  if (fromFile && isZone(fromFile)) return fromFile

  return 'UTC'
}

type Parts = { year: number; month: number; day: number; hour: number; minute: number; second: number; weekday: number }

const WEEKDAYS: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }
const formatters = new Map<string, Intl.DateTimeFormat>()

/** Wall-clock parts of an instant in a zone. Month is 1-12. */
export function partsIn(ms: number, zone: string): Parts {
  let f = formatters.get(zone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      weekday: 'short',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    })
    formatters.set(zone, f)
  }
  const get: Record<string, string> = {}
  for (const p of f.formatToParts(new Date(ms))) get[p.type] = p.value
  return {
    year: Number(get.year),
    month: Number(get.month),
    day: Number(get.day),
    hour: Number(get.hour) % 24,
    minute: Number(get.minute),
    second: Number(get.second),
    weekday: WEEKDAYS[get.weekday ?? 'Sun'] ?? 0,
  }
}

/** Minutes the zone is ahead of UTC at an instant. */
export function offsetIn(ms: number, zone: string): number {
  const p = partsIn(ms, zone)
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second)
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / 60_000)
}

/** The instant a wall-clock time in a zone names. Month is 1-12; overflow rolls over. */
export function fromLocal(zone: string, year: number, month: number, day: number, hour: number, minute: number): number {
  const guess = Date.UTC(year, month - 1, day, hour, minute)
  const first = guess - offsetIn(guess, zone) * 60_000
  const second = guess - offsetIn(first, zone) * 60_000 // settles DST edges
  return second
}

/**
 * A full date, with or without a time:
 *   2026-12-25T09:00:00-05:00   RFC3339 (offset or Z)
 *   2026-12-25 09:00            local time (seconds are allowed and dropped)
 *   2026-12-25                  local, 9:00
 * Returns epoch milliseconds, or null if it can't be read.
 */
export function parseDate(s: string, zone: string): number | null {
  const text = s.trim()

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/i.test(text)) {
    const ms = Date.parse(text.replace(/([+-]\d{2})(\d{2})$/, '$1:$2'))
    return Number.isNaN(ms) ? null : ms
  }

  const match = text.match(/^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}):(\d{2})(?::[0-5]\d)?)?$/)
  if (!match) return null
  const [, ys, mos, ds, hs = '9', mis = '0'] = match
  const [y, mo, d, h, mi] = [ys, mos, ds, hs, mis].map(Number) as [number, number, number, number, number]
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59) return null
  return fromLocal(zone, y, mo, d, h, mi)
}

/** A full date as above, or a clock time ("09:00", "9am", "5:30pm"): today, or tomorrow if past. */
export function parseAt(s: string, now: number, zone: string): number | null {
  const date = parseDate(s, zone)
  if (date !== null) return date

  const clock = parseClock(s.trim())
  if (!clock) return null
  const today = partsIn(now, zone)
  const at = fromLocal(zone, today.year, today.month, today.day, clock.h, clock.m)
  return at > now ? at : fromLocal(zone, today.year, today.month, today.day + 1, clock.h, clock.m)
}

function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

function parseClock(text: string): { h: number; m: number } | null {
  const match = text.toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/)
  if (!match) return null

  const [, hh, mm, meridiem] = match
  if (!meridiem && mm === undefined) return null // a bare "9" is too ambiguous
  let h = Number(hh)
  const m = Number(mm ?? '0')
  if (meridiem) {
    if (h < 1 || h > 12) return null
    if (meridiem === 'pm' && h !== 12) h += 12
    if (meridiem === 'am' && h === 12) h = 0
  }
  return h <= 23 && m <= 59 ? { h, m } : null
}

/** Epoch ms -> RFC3339 in the zone's wall-clock time with its offset. */
export function toLocalIso(ms: number, zone: string): string {
  const p = partsIn(ms, zone)
  const offset = offsetIn(ms, zone)
  const sign = offset >= 0 ? '+' : '-'
  const abs = Math.abs(offset)
  return (
    `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  )
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** "Fri Dec 25, 9:00am" in the zone. */
export function formatWhen(iso: string, zone: string): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms)) return iso
  const p = partsIn(ms, zone)
  const h = p.hour % 12 || 12
  const meridiem = p.hour < 12 ? 'am' : 'pm'
  return `${DAYS[p.weekday]} ${MONTHS[p.month - 1]} ${p.day}, ${h}:${pad(p.minute)}${meridiem}`
}

function pad(n: number): string {
  return String(n).padStart(2, '0')
}
