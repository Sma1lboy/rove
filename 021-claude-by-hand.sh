date -u +%T
# Anthropic's own installer, no Node needed: time it
s=$SECONDS; curl -fsSL https://claude.ai/install.sh -o /tmp/claude-install.sh; echo "curl rc=$? bytes=$(wc -c </tmp/claude-install.sh)"; head -5 /tmp/claude-install.sh
bash /tmp/claude-install.sh 2>&1 | tail -15; echo "install took $((SECONDS-s))s"
ls -la ~/.local/bin 2>&1 | head; ~/.local/bin/claude --version 2>&1 | head -2
export PATH=$HOME/.bun/bin:$PATH; rove --version
bash fresh.sh
cat > /tmp/a.mjs <<S
import * as c from "$K/cdp.mjs"
await c.connect(); await c.scale(2)
await c.sleep(4000); await c.shot("01-welcome")
console.log((await c.text()).slice(0,900)); console.log("-----\n" + await c.buttons())
process.exit(0)
S
$K/bin/node /tmp/a.mjs
screencapture -x $O/02-desktop.png
