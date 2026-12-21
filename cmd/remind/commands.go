package main

import "errors"

var errNotImplemented = errors.New("not implemented")

// runAdd parses --in/--at and --project/--global, resolves the due time via
// timeparse, writes a reminder via store, and prints the ID and resolved due time.
func runAdd(args []string) error {
	// TODO
	return errNotImplemented
}

// runList prints pending reminders from both scopes, soonest first.
func runList(args []string) error {
	// TODO
	return errNotImplemented
}

// runCheck is the hook entry point. Keep it fast and quiet.
//
// Input (stdin): hook JSON, includes "cwd" and "hook_event_name".
// Behaviour:
//   - Find pending reminders with due <= now in project (<cwd>/.claude/reminders)
//     and global (~/.claude/reminders) scopes.
//   - Claim each one atomically (os.Rename to fired/) so concurrent sessions
//     don't double-fire.
//   - Nothing due: print nothing, exit 0.
//   - Something due: print JSON to stdout, exit 0. See docs for the current
//     schema, roughly:
//       {
//         "systemMessage": "BTW: ...",                 // shown to the user
//         "hookSpecificOutput": {
//           "hookEventName": "UserPromptSubmit",
//           "additionalContext": "..."                // seen by Claude
//         }
//       }
//   - Never exit 2 here: for UserPromptSubmit that blocks the user's prompt.
func runCheck(args []string) error {
	// TODO
	return nil
}

// runDone marks a reminder as completed.
func runDone(args []string) error {
	// TODO
	return errNotImplemented
}

// runSnooze pushes a reminder's due time forward and resets it to pending.
func runSnooze(args []string) error {
	// TODO
	return errNotImplemented
}
