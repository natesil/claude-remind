package main

import (
	"fmt"
	"os"
)

func usage() {
	fmt.Fprintln(os.Stderr, `usage: remind <command> [flags]

commands:
  add     [--in DUR | --at TIME] [--project | --global] MESSAGE
  list    [--all]
  check   (hook mode: reads hook JSON on stdin, prints hook JSON on stdout)
  done    ID
  snooze  ID [--in DUR | --at TIME]`)
}

func main() {
	if len(os.Args) < 2 {
		usage()
		os.Exit(2)
	}

	var err error
	switch os.Args[1] {
	case "add":
		err = runAdd(os.Args[2:])
	case "list":
		err = runList(os.Args[2:])
	case "check":
		err = runCheck(os.Args[2:])
	case "done":
		err = runDone(os.Args[2:])
	case "snooze":
		err = runSnooze(os.Args[2:])
	case "-h", "--help", "help":
		usage()
		return
	default:
		usage()
		os.Exit(2)
	}

	if err != nil {
		fmt.Fprintln(os.Stderr, "remind:", err)
		os.Exit(1)
	}
}
