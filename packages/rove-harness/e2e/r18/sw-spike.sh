#!/bin/bash
# does a WKWebView get service workers on an app-bound domain? answers on stdout, pictures in /tmp/r18
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$(cd "$here/../../../.." && pwd); o=/tmp/r18; mkdir -p $o; D=$SIM_UDID
cd $o
echo "127.0.0.1 app.rovetest.dev frames.rovetest.dev" | sudo tee -a /etc/hosts >/dev/null
/usr/bin/openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 30 -subj "/CN=r18 test CA" 2>/dev/null
/usr/bin/openssl req -newkey rsa:2048 -nodes -keyout s.key -out s.csr -subj "/CN=app.rovetest.dev" 2>/dev/null
printf "subjectAltName=DNS:app.rovetest.dev,DNS:frames.rovetest.dev\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE" > ext
/usr/bin/openssl x509 -req -in s.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out s.pem -days 30 -extfile ext 2>/dev/null
xcrun simctl keychain "$D" add-root-cert $o/ca.pem
node "$here/sw-server.mjs" & bun "$here/probe-server.ts" &
sleep 3; curl -s --cacert $o/ca.pem https://app.rovetest.dev:8443/sw.js | head -1
js() { curl -s -m 100 -X POST --data-binary "$1" http://127.0.0.1:18977/run; echo; }
shot() { xcrun simctl io "$D" screenshot "$o/$1.png" >/dev/null 2>&1; }
launch() { xcrun simctl terminate "$D" run.rove.app 2>/dev/null; xcrun simctl launch "$D" run.rove.app "$@" >/dev/null; sleep 14; }
build() {
  (cd "$repo/packages/rove-ios" && xcodegen generate -q && xcodebuild -scheme RoveMobile -destination "id=$D" -derivedDataPath build/dd build -quiet 2>&1 | grep error:)
  xcrun simctl install "$D" "$repo/packages/rove-ios/build/dd/Build/Products/Debug-iphonesimulator/RoveMobile.app"
}
ask='return JSON.stringify({ worker: "serviceWorker" in navigator, push: "PushManager" in window, notification: typeof Notification, result: window.result ?? null, title: document.title })'
late='const t=async()=>{ if(!("serviceWorker" in navigator)) return "no serviceWorker in navigator"; try{ await navigator.serviceWorker.register("/sw.js"); await Promise.race([navigator.serviceWorker.ready,new Promise((_,no)=>setTimeout(()=>no(new Error("never ready")),8000))]); for(let i=0;i<40&&!navigator.serviceWorker.controller;i++) await new Promise(r=>setTimeout(r,100)); return await (await fetch("/__port/x")).text() }catch(e){ return "failed: "+e } }; return JSON.stringify({ splash: Boolean(document.getElementById("relay-splash")), href: location.href.replace(/(code|token)=[^&]+/g,"$1=.."), worker: await t() })'
walk() {
  echo "=== $1: the page loaded from its address"
  launch -resetPairing -pairLink "https://app.rovetest.dev:8443/#token=x"; sleep 6; js "$ask"; shot "sw-$1-loaded"
  echo "=== $1: the relay loader, given to the web view as that address's page"
  launch -resetPairing -pairLink "https://app.rovetest.dev:8443/#code=abcdefgh&token=x"; js "$late"; shot "sw-$1-loader"
}
W="$repo/packages/rove-ios/Sources/RoveMobile/Shell/WebShellView.swift"
cp "$here/Probe.swift" "$repo/packages/rove-ios/Sources/RoveMobile/Shell/Probe.swift"
sed -i '' 's/^        context.coordinator.load(web)$/        Probe.start(web); context.coordinator.load(web)/' "$W"
build; walk plain
sed -i '' 's/^        config.allowsInlineMediaPlayback = true$/&; config.limitsNavigationsToAppBoundDomains = true/' "$W"
grep -c limitsNavigationsToAppBoundDomains "$W"
sed -i '' 's/^        ITSAppUsesNonExemptEncryption: false$/&\n        WKAppBoundDomains: [rovetest.dev]/' "$repo/packages/rove-ios/project.yml"
grep -A1 ITSAppUsesNonExemptEncryption "$repo/packages/rove-ios/project.yml"
build; walk bound
