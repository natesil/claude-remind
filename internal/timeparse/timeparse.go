// Package timeparse turns user-facing times into absolute timestamps.
//
// Supported (planned):
//
//	--in 90m, --in 2h, --in 3d
//	--at 2026-12-22T09:00:00-05:00   (RFC3339)
//	--at "tomorrow 9am", --at "15:30"
package timeparse

import "time"

// In resolves a relative duration like "2h" or "3d" against now.
func In(s string, now time.Time) (time.Time, error) {
	// TODO: time.ParseDuration doesn't handle "d"
	return time.Time{}, nil
}

// At resolves an absolute or natural-language time against now, in now's location.
func At(s string, now time.Time) (time.Time, error) {
	// TODO
	return time.Time{}, nil
}
