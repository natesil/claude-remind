# remind

Conversational reminders for Claude Code.

> "Remind me in 2 hours to check the staging deploy."

Reminders are Markdown files in `.claude/reminders/` (project) or `~/.claude/reminders/` (global). A `UserPromptSubmit` hook checks for due reminders and surfaces them as a short BTW.

Reminders fire on your next prompt (or session start) after they come due. This is not a real-time alarm.

## Install

```
/plugin marketplace add natesil/claude-remind
/plugin install remind@remind
```

## Usage

Ask Claude conversationally, or call it directly:

```
/remind add --in 2h "check CI"
/remind add --at "tomorrow 9am" --global "renew domain"
/remind list
/remind done <id>
/remind snooze <id> --in 1h
```

Add `.claude/reminders/` to your project's `.gitignore` to keep reminders personal.

## Development

```
make build   # current platform
make dist    # all platforms + checksums into dist/
make test
```

## Releases

Merging to `main` runs `.github/workflows/release.yml`. It picks the next version from [Conventional Commits](https://www.conventionalcommits.org) since the last tag (`feat` → minor, `fix`/`perf` → patch, `!` or `BREAKING CHANGE` → major, anything else → no release), builds all platforms, tags, publishes a GitHub release with the binaries and `checksums.txt`, then commits the bumped `plugin.json` version.

Binaries aren't stored in the repo. On first run, `bin/remind` downloads the binary for the installed version from its release, verifies the checksum, and caches it in `.cache/`. A local `make build` output in `bin/` takes precedence, for development.

Nothing releases until the first breaking change (`feat!:` or a `BREAKING CHANGE:` footer), which releases `1.0.0`. After that, versions bump from the last tag as above.

Check what the next version would be locally with `scripts/next-version.sh`.

## License

MIT
