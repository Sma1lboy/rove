#!/bin/bash
# the app on a hosted simulator, the build before this change and the one after; pictures in /tmp/r18
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../.." && pwd); o=/tmp/r18; mkdir -p $o; D=$SIM_UDID
cd $o
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 30 -subj "/CN=r18 test CA" 2>/dev/null
/usr/bin/openssl req -newkey rsa:2048 -nodes -keyout s.key -out s.csr -subj "/CN=relay.localhost" 2>/dev/null
printf "subjectAltName=DNS:relay.localhost,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE" > ext
/usr/bin/openssl x509 -req -in s.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out s.pem -days 30 -extfile ext 2>/dev/null
xcrun simctl keychain "$D" add-root-cert $o/ca.pem
cd "$repo"; (cd packages/rove-web && bunx vite build --logLevel warn && bun scripts/build-relay-shell.ts >/dev/null)
bun "$here/homes.ts" > $o/homes.log 2>&1 &
node "$here/tls.mjs" & bun "$here/probe-server.ts" &
for i in $(seq 240); do [ -f $o/ready ] && break; sleep 2; done
[ -f $o/ready ] || { tail -30 $o/homes.log | sed -E 's/(code|token)=[^& ]+/\1=../g'; exit 1; }
cat $o/homes.log
v() { python3 -c "import json,sys;print(eval('json.load(open(\"/tmp/r18/vars.json\"))'+sys.argv[1]))" "$1"; }
js() { curl -s -m 100 -X POST --data-binary "$1" http://127.0.0.1:18977/run; echo; }
shot() { xcrun simctl io "$D" screenshot "$o/$1.png" >/dev/null 2>&1; }
launch() { xcrun simctl terminate "$D" run.rove.app 2>/dev/null; xcrun simctl launch "$D" run.rove.app "$@" >/dev/null; sleep 14; }
ready() { for _ in $(seq 15); do js "return document.querySelectorAll('[data-row]').length" | grep -qE "^[1-9]" && break; sleep 3; done; }
seed() { # $1 = task, $2 = the tab's address
  js "localStorage.setItem('rove.web.panels', JSON.stringify({ ['$1']: { columns: [{ kind: 'browser', active: 't1', recent: ['t1'], next: 2, tabs: [{ id: 't1', urls: ['$2'], at: 0 }] }], weights: {} } })); localStorage.setItem('rove.web.panelOpen', '1'); localStorage.setItem('rove.web.phoneView', JSON.stringify({ ['$1::tab-1']: 'browser' })); return 'seeded'"
}
browser() { js "const TASK='$1'; $(cat "$here/open-browser.js")"; }
pngs() { ls "$1/.rove/attachments"/*.png 2>/dev/null | wc -l | tr -d ' '; }
build() {
  cp "$here/Probe.swift" "$repo/packages/rove-ios/Sources/RoveMobile/Shell/Probe.swift"
  sed -i '' 's/^        context.coordinator.load(web)$/        Probe.start(web); context.coordinator.load(web)/' "$repo/packages/rove-ios/Sources/RoveMobile/Shell/WebShellView.swift"
  (cd "$repo/packages/rove-ios" && xcodegen generate -q && xcodebuild -scheme RoveMobile -destination "id=$D" -derivedDataPath build/dd build -quiet 2>&1 | grep error:)
  xcrun simctl install "$D" "$repo/packages/rove-ios/build/dd/Build/Products/Debug-iphonesimulator/RoveMobile.app"
}
walk() {
  n=$1; echo "=== $n: paired by the computer's own address"
  lt=$(v "['lan']['task']"); lh=$(v "['lan']['home']")
  launch -resetPairing -pairLink "$(v "['lan']['url']")"; ready; shot "$n-1-home"
  seed "$lt" "$(v "['lesson']")"; launch; ready
  browser "$lt"; shot "$n-2-localhost-page"
  p0=$(pngs "$lh")
  js "$(cat "$here/mark.js")"; shot "$n-3-marking"
  js "$(cat "$here/send.js")"; sleep 3; shot "$n-4-added-to-chat"
  echo "pictures in the computer's attachments: $p0 before, $(pngs "$lh") after"
  new=$(ls -t "$lh/.rove/attachments"/*.png 2>/dev/null | head -1); [ -n "$new" ] && [ "$(pngs "$lh")" != "$p0" ] && cp "$new" "$o/$n-5-the-picture-sent.png"
  echo "--- an address on the computer's network"
  seed "$lt" "$(v "['shop']")"; launch; ready
  browser "$lt"; shot "$n-6-network-address"
  js "localStorage.clear(); sessionStorage.clear(); return 1"
  echo "--- through the relay"
  rt=$(v "['relay']['task']")
  launch -resetPairing -pairLink "$(v "['relay']['url']")"; ready
  seed "$rt" "$(v "['lesson']")"; launch; ready
  browser "$rt"; sleep 3; shot "$n-7-relay-localhost-page"
  js "localStorage.clear(); sessionStorage.clear(); return 1"
}
goto() { # the address bar, as a person would
  js "const bar=[...document.querySelectorAll('input.browser-url')].find(e=>e.getClientRects().length); if(!bar) return 'no address bar'; bar.focus(); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(bar,'$1'); bar.dispatchEvent(new Event('input',{bubbles:true})); await new Promise(r=>setTimeout(r,300)); bar.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true})); bar.form?.requestSubmit?.(); await new Promise(r=>setTimeout(r,6000)); const s=[...document.querySelectorAll(\"section[data-kind='browser']\")].find(e=>e.getClientRects().length); return JSON.stringify({bar:bar.value, frame:s?.querySelector('iframe')?.getAttribute('src')?.replace(/[A-Za-z0-9_-]{20,}/g,'..'), buttons:[...(s?.querySelectorAll('button')??[])].filter(b=>b.getClientRects().length).map(b=>b.getAttribute('aria-label')||b.textContent.trim()), text:(s?.innerText??'').replace(/\s+/g,' ').slice(0,200)})"
}
build
lt=$(v "['lan']['task']")
launch -resetPairing -pairLink "$(v "['lan']['url']")"; ready
js "localStorage.removeItem('rove.web.panels'); return 1"
seed "$lt" "$(v "['shop']")"; launch; ready
browser "$lt"; shot "after-6-network-address"
js "return localStorage.getItem('rove.web.panels').replace(/[A-Za-z0-9_-]{20,}/g,'..').slice(0,300)"
echo "--- typed in the address bar"
goto "$(v "['lesson']")"; shot "after-6b-typed-localhost"
goto "$(v "['shop']")"; shot "after-6c-typed-network-address"
