osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to click button "Cancel" of window 1' 2>&1 | tail -1
osascript -e 'tell application "Rove" to quit'; sleep 4
sudo scutil --set ComputerName "MacBook"; sudo scutil --set LocalHostName MacBook; sudo scutil --set HostName MacBook
env -i HOME="$HOME" USER="$USER" PATH=/usr/bin:/bin /usr/bin/open -a /Applications/Rove.app --args --remote-debugging-port=9333
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
console.log(await c.connect()); await c.scale(2)
await c.sees("coding agent is installed"); await c.sleep(1500); await c.shot("01-welcome")
console.log(await c.text())
await c.click("Set up an agent"); await c.sleep(2500); await c.shot("02-engines")
console.log("-----\n" + await c.text())
console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
osascript -e 'tell application "System Events" to get name of every process whose background only is false' 2>&1
