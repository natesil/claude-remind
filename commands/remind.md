---
description: Manage reminders (add, list, done, snooze)
argument-hint: add --in 2h "message" | list | done <id> | snooze <id> --in 1h
allowed-tools: Bash(${CLAUDE_PLUGIN_ROOT}/bin/remind:*)
---

Run `"${CLAUDE_PLUGIN_ROOT}/bin/remind" $ARGUMENTS` and report the result in one short line.
