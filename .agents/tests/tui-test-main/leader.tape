# Set DUCC_DEMO to a shell script that launches a local TUI with a room selected.
Output leader.gif
Set Shell bash
Set Width 1100
Set Height 510
Set FontSize 17
Set Padding 0
Set TypingSpeed 55ms
Set Framerate 8
Hide
Type 'sh "$DUCC_DEMO"'
Enter
Sleep 6s
Show
Type "How do I skip duplicate books?"
Sleep 800ms
Ctrl+X
Sleep 1250ms
Screenshot leader.png
Type "p"
Sleep 800ms
Type "new room"
Sleep 1s
Screenshot palette.png
Escape
Sleep 1s
Screenshot draft.png
Ctrl+X
Sleep 350ms
Type "n"
Sleep 1s
Screenshot new-room.png
Escape
Sleep 650ms
Ctrl+C
