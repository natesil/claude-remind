# Records docs/demo.gif with VHS (github.com/charmbracelet/vhs): `vhs docs/demo.tape`
# Expects this repo at ~/claude-remind and an empty git repo at ~/acme-api.

Output docs/demo.gif
Set Shell bash
Set FontSize 18
Set Width 1200
Set Height 820
Set Padding 24
Set TypingSpeed 35ms
Set Framerate 20

Hide
Type "cd ~/acme-api && clear && claude --plugin-dir ~/claude-remind --allowedTools mcp__remind__add,mcp__remind__list,mcp__remind__done,mcp__remind__snooze"
Enter
Sleep 9s
Show
Sleep 1s

Type "remind me to check on ticket 12345 in 10"
Sleep 500ms
Enter
Sleep 2s
Wait+Screen@90s /for shortcuts/
Sleep 2.5s

Type "I already checked it, mark it done"
Sleep 500ms
Enter
Sleep 2s
Wait+Screen@90s /for shortcuts/
Sleep 2.5s

Type "remind me on Monday to implement the new api feature after I hear back from the customer"
Sleep 500ms
Enter
Sleep 2s
Wait+Screen@90s /for shortcuts/
Sleep 2.5s

Type "/remind list"
Sleep 500ms
Enter
Sleep 3.5s

Type "remind me in 10s to check the status of the GitHub action"
Sleep 500ms
Enter
Sleep 2s
Wait+Screen@90s /for shortcuts/
Sleep 12s
Sleep 3s

Type "the build is still going, snooze it 10 minutes"
Sleep 500ms
Enter
Sleep 2s
Wait+Screen@90s /for shortcuts/
Sleep 4s
