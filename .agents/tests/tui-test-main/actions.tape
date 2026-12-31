Output actions.gif
Set Shell bash
Set Width 1400
Set Height 700
Set FontSize 17
Set Framerate 6
Set TypingSpeed 1ms
Hide
Type 'cd ../../.. && export HOME=$(mktemp -d) && export DUCK_CONFIG_DIR="$HOME/.config/Ducc" DUCK_DATA_DIR="$HOME/data" && unset DUCC_TOKEN DUCC_URL AIHUB_API_KEY NO_COLOR'
Enter
Sleep 300ms
Type 'bun --no-env-file scripts/ducc.ts room create Notes && bun --no-env-file scripts/ducc.ts tui'
Enter
Sleep 6s
Type "Please review the release notes."
Sleep 500ms
Enter
Sleep 1s
Type "What should I add to the changelog?"
Sleep 500ms
Show
Screenshot actions-chat.png
Ctrl+D
Sleep 500ms
Screenshot actions-leader.png
Type "e"
Sleep 900ms
Screenshot actions-export.png
Enter
Sleep 500ms
Screenshot actions-destinations.png
Escape
Sleep 400ms
Ctrl+D
Sleep 400ms
Type "d"
Sleep 1s
Screenshot actions-ducks.png
Escape
Sleep 500ms
Ctrl+D
Sleep 400ms
Type "m"
Sleep 2s
Screenshot actions-market.png
Escape
Sleep 500ms
Ctrl+D
Sleep 400ms
Type ","
Sleep 1s
Screenshot actions-preferences.png
Sleep 400ms
Hide
Ctrl+C
