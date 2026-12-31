export PATH=$HOME/.bun/bin:$PATH
echo Ly8gaGVscGVycyBvbiB0b3Agb2YgY2RwLm1qczogY2xpY2tSZSgvcmUvKSBtYXRjaGVzIHRoZSB2aXNpYmxlIGNvbnRyb2wncyB0ZXh0IHdpdGggd2hpdGVzcGFjZSBmb2xkZWQKY29uc3QgSyA9IHByb2Nlc3MuZW52LksKZXhwb3J0IGNvbnN0IGMgPSBhd2FpdCBpbXBvcnQoSyArICIvY2RwLm1qcyIpCmV4cG9ydCBjb25zdCBUID0gYXN5bmMgKG4sIGZyb20pID0+IHsgbGV0IHMgPSAoYXdhaXQgYy50ZXh0KCkpLnJlcGxhY2UoL1xzKy9nLCAiICIpOyBpZiAoZnJvbSkgcyA9IHMucmVwbGFjZShmcm9tLCAiIik7IHJldHVybiBzLnNsaWNlKDAsIG4pIH0KZXhwb3J0IGNvbnN0IGNsaWNrUmUgPSBhc3luYyAocmUsIHNlbCA9ICJidXR0b24sYSxbcm9sZT1idXR0b25dLFtyb2xlPW9wdGlvbl0sW3JvbGU9dGFiXSxbcm9sZT1tZW51aXRlbV0sW3JvbGU9c3dpdGNoXSIpID0+IHsKICBjb25zdCBwID0gYXdhaXQgYy5ldihTdHJpbmcucmF3YCgoKSA9PiB7IGNvbnN0IHJlID0gJHtyZX07IGNvbnN0IGFsbCA9IFsuLi5kb2N1bWVudC5xdWVyeVNlbGVjdG9yQWxsKCR7SlNPTi5zdHJpbmdpZnkoc2VsKX0pXS5maWx0ZXIoZSA9PiB7IGNvbnN0IHIgPSBlLmdldEJvdW5kaW5nQ2xpZW50UmVjdCgpOyByZXR1cm4gci53aWR0aCA+IDAgJiYgci5oZWlnaHQgPiAwIH0pOyBjb25zdCB0eCA9IGUgPT4gKChlLmdldEF0dHJpYnV0ZSgiYXJpYS1sYWJlbCIpIHx8ICIiKSArICIgIiArIChlLmlubmVyVGV4dCB8fCAiIikpLnJlcGxhY2UoL1xzKy9nLCAiICIpLnRyaW0oKTsgY29uc3QgZSA9IGFsbC5maW5kKGUgPT4gcmUudGVzdCh0eChlKSkpOyBpZiAoIWUpIHJldHVybiBudWxsOyBlLnNjcm9sbEludG9WaWV3KHtibG9jazoibmVhcmVzdCJ9KTsgY29uc3QgciA9IGUuZ2V0Qm91bmRpbmdDbGllbnRSZWN0KCk7IHJldHVybiB7IHg6IHIueCArIHIud2lkdGggLyAyLCB5OiByLnkgKyByLmhlaWdodCAvIDIsIHQ6IHR4KGUpLnNsaWNlKDAsIDYwKSB9IH0pKClgKQogIGlmICghcCkgeyBjb25zb2xlLmxvZygibm8gbWF0Y2ggIiArIHJlKTsgcmV0dXJuIGZhbHNlIH0KICBhd2FpdCBjLmNsaWNrQXQocC54LCBwLnkpOyBjb25zb2xlLmxvZyhgY2xpY2tlZCBbJHtwLnR9XSBAJHtNYXRoLnJvdW5kKHAueCl9LCR7TWF0aC5yb3VuZChwLnkpfSAkeyhEYXRlLm5vdygpIC8gMTAwMCkudG9GaXhlZCgxKX1gKTsgcmV0dXJuIHAKfQo= | base64 -d > $K/more.mjs
date -u +%T; osascript -e 'tell application "System Events" to tell process "Install Command Line Developer Tools" to get value of every static text of window 1' 2>&1 | cut -c1-200
cat > /tmp/b.mjs <<'S'
const { c, T, clickRe } = await import(process.env.K + "/more.mjs")
await c.connect(); await c.scale(2)
if (!(await c.where("自定义 Bot"))) { await c.click("Bot"); await c.sleep(2500) }
await clickRe("/^Rove 管理会话/"); await c.sleep(1200); await c.shot("01-rove-role"); console.log("ROLE: " + (await T(900, /^.*?未分组/)))
await clickRe("/^(设置|添加) ?Rove/"); await c.sleep(1500); await c.shot("02-rove-setup"); console.log("SETUP: " + (await T(900, /^.*?未分组/)))
console.log("BTN: " + (await c.buttons()).replace(/^.*?设置 \| /,""))
process.exit(0)
S
$K/bin/node /tmp/b.mjs
