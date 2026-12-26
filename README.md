# remind

Conversational reminders for Claude Code, built as a mod.

```
/plugin install remind --marketplace natesil/claude-remind
```

![Setting, completing, listing and snoozing reminders in Claude Code](docs/demo.gif)

> "Remind me to check on this ticket at the end of the week."

Claude creates a reminder for Friday 9am. When it comes due in an open session, you get:

- a toast and a desktop notification (where your terminal supports one)
- a row above the prompt with **Done**, **Snooze 1h** and **Hide**
- a one-line "BTW" from Claude in its next reply

Tell Claude "that's done" or "push it to tomorrow" and it marks or snoozes it. Say "I meant Thursday" and it reschedules one that hasn't come due yet.

Reminders are Markdown files in `.claude/reminders/` (project) or `~/.claude/reminders/` (global), so you can read, edit or delete them by hand. A reminder that comes due while no session is open fires when the next one starts. If several sessions are open, exactly one fires it. One you haven't marked done or snoozed is back above the prompt next time you start Claude Code.

```markdown
---
id: mjf3k2-a9x1
due: 2026-12-25T09:00:00-05:00
created: 2026-12-21T14:10:00-05:00
status: pending
---
Check on the billing ticket.
```

Only `due` is required if you write one yourself; without an offset it's read in your local time. The file name is the reminder's id.

Pending reminders sit in `reminders/`, shown ones in `reminders/fired/`, finished ones in `reminders/done/`.

## What it touches

Everything runs locally inside Claude Code. The mod makes no network requests and sends your reminders nowhere.

- **Files:** reads and writes Markdown files under `.claude/reminders/` in the current project and `~/.claude/reminders/`. Nothing else is written.
- **System info:** reads the `TZ`, `HOME` and `USERPROFILE` environment variables, and `/etc/localtime` and `/etc/timezone`, only to work out your time zone and home folder.
- **Claude Code:** registers the `add`, `list`, `edit`, `done` and `snooze` tools and the `/remind` command, and keeps this session's due reminders in Claude Code's session state. When a reminder comes due, it shows a toast, a desktop notification and a row above the prompt, and adds a short note naming the reminder to your next prompt so Claude can mention it. When you close a reminder yourself (a button, `/remind`, another session or by hand), your next prompt gets a one-line note saying so, so Claude doesn't offer to close it again. Prompts get no note when nothing changed. The `add` tool's description asks Claude to offer a reminder when you mention something for later.
- **Retention:** reminders stay on disk until you delete the files. Done ones move to `reminders/done/`.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install remind --marketplace natesil/claude-remind
```

From a shell:

```
claude plugin install remind --marketplace natesil/claude-remind
```

## Usage

Ask Claude conversationally, or use the command:

```
/remind add --in 2h check CI
/remind add --at "2026-12-25 09:00" check CI
/remind add --at 5pm --global call the bank
/remind list
/remind edit <id> --at "2026-12-24 13:00"
/remind edit <id> check CI on main
/remind done <id>
/remind snooze <id> --in 1h
```

`--in` takes `30s`, `30m`, `2h`, `1h30m`, `3d`, `1w`. `--at` takes `YYYY-MM-DD HH:MM`, `YYYY-MM-DD` (9am), a clock time like `9am` or `17:30` (today, or tomorrow if past), or RFC3339 with an offset. `edit` changes the time, the message or both on any open reminder; `snooze` only works once a reminder has come due. Reminders are project-scoped unless you pass `--global`. Ids can be shortened to any unique prefix.

### Time zone

Times are read in your local time zone, taken from `TZ` if set, otherwise from `/etc/localtime` (macOS, Linux). On Windows, set `TZ` to an IANA name such as `America/New_York` in the `env` block of `~/.claude/settings.json`; otherwise times are UTC.

Add `.claude/reminders/` to your project's `.gitignore` to keep reminders personal.

## Development

```
claude --plugin-dir .      # run Claude Code with this checkout loaded; edits hot-reload
claude plugin validate .   # check the manifest and hooks module
claude plugin test .       # run tests/*.test.ts
```

Claude Code writes the API types to `.claude-plugin/types/` the first time it loads the mod, after which `tsc -p .` type-checks it.

Layout: `hooks/register.tsx` wires everything up to Claude Code (tools, timer, prompt context, UI); `hooks/actions.ts` is what you can do with a reminder; `hooks/command.ts` parses `/remind`; `hooks/prompts.ts` is the text Claude reads; `hooks/reminders.ts` reads and writes the files; `hooks/time.ts` parses and formats times. Tests in `tests/` run against an in-memory filesystem and a mocked clock.

Requires a Claude Code version with mods (hooks modules) enabled.

## Releases

Pushes to `main` run `.github/workflows/release.yml`: it validates and tests the mod, then picks the next version from [Conventional Commits](https://www.conventionalcommits.org) since the last tag (`feat` → minor, `fix`/`perf` → patch, `!` or `BREAKING CHANGE` → major, anything else → no release), bumps `plugin.json`, tags, and publishes a GitHub release.

Check what the next version would be with `scripts/next-version.sh`.

## License

MIT
