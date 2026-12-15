#!/bin/bash
#
# Run commands in a real Terminal window, save what the window shows as text
# and take a screenshot of that window.
#
#   scripts/shot.sh <name> '<command>' ['<command>' ...]
#
# writes runs/<name>.txt (the window's text) and $PICS/<name>.png (the
# screenshot; PICS defaults to the book repo's chapters/pics). COLS sets the
# width (80). The commands are typed at a "$ " prompt in a window opened in
# this repo, one after another, and the picture is taken when the last one
# returns. An argument "@sleep N" is not typed: the script waits N seconds
# there, as a person would between two commands. If the text holds a value
# from .env (the API key, a Keycloak password), nothing is kept and the script fails. macOS only: it drives Terminal.app with AppleScript and needs the
# Screen Recording permission for screencapture.
set -euo pipefail

NAME="$1"; shift
REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PICS="${PICS:-$HOME/mcp-for-ai-engineers/chapters/pics}"
COLS="${COLS:-80}"
FONT="${FONT:-26}"
mkdir -p "$REPO/runs" "$PICS"

# The commands go to the window through a file, so no quoting is lost.
CMDS="$(mktemp -t shot-cmds)"
printf '%s\n' "$@" > "$CMDS"

WID="$(osascript - "$REPO" "$CMDS" "$COLS" "$FONT" "$REPO/runs/$NAME.txt" "${WAIT_MAX:-0}" <<'OSA'
on used(shown, cols)
  -- the number of rows in use on the screen: a line longer than the window wraps
  set n to 0
  set rowsSoFar to 0
  repeat with ln in paragraphs of shown
    set len to count of (ln as text)
    if len is 0 then
      set rowsSoFar to rowsSoFar + 1
    else
      set rowsSoFar to rowsSoFar + ((len + cols - 1) div cols)
      set n to rowsSoFar
    end if
  end repeat
  return n
end used

on atPrompt(shown)
  set lastLine to ""
  repeat with ln in paragraphs of shown
    if (ln as text) is not "" then set lastLine to (ln as text)
  end repeat
  return lastLine is "$" or lastLine is "$ "
end atPrompt

on run argv
  set repo to item 1 of argv
  set cmdFile to item 2 of argv
  set cols to (item 3 of argv) as integer
  set fontSize to (item 4 of argv) as integer
  set outFile to item 5 of argv
  set waitMax to (item 6 of argv) as number
  set cmds to paragraphs of (read POSIX file cmdFile as «class utf8»)
  tell application "Terminal"
    set t to do script "cd " & quoted form of repo & " && PROMPT='$ ' RPROMPT='' && unsetopt PROMPT_SP && clear && printf '\\e[3J'"
    set w to first window whose tabs contains t
    set current settings of t to settings set "Basic"
    -- black on white, for print
    set background color of t to {65535, 65535, 65535}
    set normal text color of t to {0, 0, 0}
    set bold text color of t to {0, 0, 0}
    set cursor color of t to {30000, 30000, 30000}
    set font size of t to fontSize
    set number of columns of t to cols
    set number of rows of t to 60
    delay 1.5
    repeat with c in cmds
      if (c as text) starts with "@sleep " then
        delay ((text 8 thru -1 of (c as text)) as number)
      else if (c as text) is not "" then
        do script (c as text) in t
        delay 1
        -- the command has returned when the last line on the screen is the bare prompt
        -- (WAIT_MAX seconds at most, for a screen where a background job writes after the prompt)
        set waited to 0
        repeat until my atPrompt(history of t) or (waitMax > 0 and waited ≥ waitMax)
          delay 0.5
          set waited to waited + 0.5
        end repeat
      end if
    end repeat
    delay 0.7
    set shown to (history of t)
    set n to my used(shown, cols)
    set number of rows of t to n
    delay 0.7
    set f to open for access POSIX file outFile with write permission
    set eof f to 0
    set shown to (history of t)
    write shown to f as «class utf8»
    close access f
    return id of w
  end tell
end run
OSA
)"
rm -f "$CMDS"

screencapture -x -o -l "$WID" "$PICS/$NAME.png"
osascript -e "tell application \"Terminal\" to close (every window whose id is $WID) saving no" >/dev/null

# Drop the title bar (it names the machine's user), and the trailing blank lines of the text.
TITLEBAR="${TITLEBAR:-30}"
H="$(sips -g pixelHeight "$PICS/$NAME.png" | awk '/pixelHeight/{print $2}')"
W="$(sips -g pixelWidth "$PICS/$NAME.png" | awk '/pixelWidth/{print $2}')"
magick "$PICS/$NAME.png" -crop "${W}x$((H - TITLEBAR))+0+${TITLEBAR}" +repage -background white -alpha remove -alpha off -bordercolor '#999999' -border 1 "$PICS/$NAME.png"
perl -0pi -e 's/\s+\z/\n/' "$REPO/runs/$NAME.txt"

# Never keep a run that shows a secret.
if [ -f "$REPO/.env" ]; then
  while IFS='=' read -r _ value; do
    if [ "${#value}" -ge 8 ] && grep -qF -- "$value" "$REPO/runs/$NAME.txt"; then
      rm -f "$REPO/runs/$NAME.txt" "$PICS/$NAME.png"
      echo "shot.sh: $NAME showed a value from .env; nothing was kept" >&2
      exit 1
    fi
  done < "$REPO/.env"
fi
echo "runs/$NAME.txt  $PICS/$NAME.png"
