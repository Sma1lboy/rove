osascript -e 'tell application "System Events" to get name of every process whose background only is false'
osascript <<'S' 2>&1
tell application "System Events"
  set out to ""
  repeat with p in (every process)
    try
      if (count of windows of p) > 0 then
        set out to out & (name of p) & ": "
        repeat with w in (windows of p)
          try
            set out to out & "[" & (name of w as text) & " btn=" & (name of every button of w as text) & "] "
          end try
        end repeat
        set out to out & linefeed
      end if
    end try
  end repeat
  return out
end tell
S
