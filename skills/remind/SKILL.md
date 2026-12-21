---
name: remind
description: Create, list, or complete reminders. Use when the user asks to be reminded of something later ("remind me to...", "in 2 hours tell me...", "tomorrow morning remind me...").
---

# Reminders

Never compute timestamps yourself. Pass relative or natural times to the binary and let it resolve them.

Scope: use `--project` when the reminder is about this codebase, `--global` otherwise. If unclear, default to project when inside a repo.

## Commands

```bash
"${CLAUDE_PLUGIN_ROOT}/bin/remind" add --in 2h "Check whether the staging deploy finished"
"${CLAUDE_PLUGIN_ROOT}/bin/remind" add --at "tomorrow 9am" --global "Renew domain"
"${CLAUDE_PLUGIN_ROOT}/bin/remind" list
"${CLAUDE_PLUGIN_ROOT}/bin/remind" done <id>
"${CLAUDE_PLUGIN_ROOT}/bin/remind" snooze <id> --in 1h
```

After `add`, confirm to the user in one short line with the resolved due time the command prints.
