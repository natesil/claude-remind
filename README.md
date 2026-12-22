# remind

Conversational reminders for Claude Code, built as a mod.

> "Remind me to check on this ticket at the end of the week."

Claude creates a reminder for Friday 9am. When it comes due, you get a toast and a row above the prompt, and Claude is told about it too.

Reminders are Markdown files in `.claude/reminders/` (project) or `~/.claude/reminders/` (global), so you can read, edit or delete them by hand.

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
/remind add --at "2026-12-25 09:00" check CI
/remind add --in 2h check CI
/remind list
/remind done <id>
/remind snooze <id> --in 1h
```

Add `.claude/reminders/` to your project's `.gitignore` to keep reminders personal.

## Development

```
claude --plugin-dir .      # run Claude Code with this checkout loaded; edits hot-reload
claude plugin validate .   # check the manifest and hooks module
claude plugin test .       # run tests/*.test.ts
```

Claude Code writes the API types to `.claude-plugin/types/` the first time it loads the mod, after which `tsc -p .` type-checks it.

## Releases

Pushes to `main` run `.github/workflows/release.yml`: it validates and tests the mod, then picks the next version from [Conventional Commits](https://www.conventionalcommits.org) since the last tag (`feat` → minor, `fix`/`perf` → patch, `!` or `BREAKING CHANGE` → major, anything else → no release), bumps `plugin.json`, tags, and publishes a GitHub release.

Nothing releases until the first breaking change (`feat!:` or a `BREAKING CHANGE:` footer), which releases `1.0.0`. Check what the next version would be with `scripts/next-version.sh`.

## License

MIT
