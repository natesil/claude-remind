// Package store reads and writes reminder files.
//
// Layout per scope:
//
//	<root>/reminders/<id>.md        pending
//	<root>/reminders/fired/<id>.md  fired, awaiting done/snooze
//	<root>/reminders/done/<id>.md   completed
//
// Global root:  ~/.claude
// Project root: <cwd>/.claude
//
// File format:
//
//	---
//	id: 01JFX...
//	due: 2026-12-22T09:00:00-05:00
//	created: 2026-12-21T14:10:00-05:00
//	status: pending
//	---
//	Message body.
package store

import "time"

type Scope string

const (
	Project Scope = "project"
	Global  Scope = "global"
)

type Status string

const (
	Pending Status = "pending"
	Fired   Status = "fired"
	Done    Status = "done"
)

type Reminder struct {
	ID      string
	Due     time.Time
	Created time.Time
	Status  Status
	Scope   Scope
	Body    string
	Path    string // file path on disk, set when loaded
}

// Root returns the .claude directory for a scope.
func Root(scope Scope, cwd string) (string, error) {
	// TODO
	return "", nil
}

// Save writes a reminder to disk.
func Save(r *Reminder) error {
	// TODO
	return nil
}

// Load reads every reminder in a scope.
func Load(scope Scope, cwd string) ([]*Reminder, error) {
	// TODO
	return nil, nil
}

// Due returns pending reminders whose due time is at or before now.
func Due(rs []*Reminder, now time.Time) []*Reminder {
	// TODO
	return nil
}

// Claim atomically moves a pending reminder to fired/. Returns false if
// another process got there first.
func Claim(r *Reminder) (bool, error) {
	// TODO
	return false, nil
}
