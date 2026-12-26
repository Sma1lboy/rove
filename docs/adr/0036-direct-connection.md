# 0036: A direct connection between the page and the computer

Status: accepted (2026-12-26)

## Context

A page on the owner's domain goes out to Cloudflare and back even when the computer is in the same room. A page cannot choose a proxy, an https page may not open `http://192.168.x.x`, and Chrome asks for permission before `fetch` (142) or a WebSocket (147) reaches a local address. A WebRTC data channel needs neither. Chrome lists a permission for WebRTC as proposed, with no version (chromestatus 5065884686876672).

## Decision

1. `POST /rtc` (`rove-bridge/src/transport/direct/hub.ts`) trades a signed-in page's offer for an answer. There are no STUN or TURN servers, so only a path that already exists can connect. It requires a token: being on this computer is not enough. Refusals carry no address.
2. The bridge opens a UDP port only for an accepted offer. An unfinished handshake is closed after 10 s; there are at most 32 connections and 8 per device.
3. Each channel becomes one WebSocket to an inner entrance on `127.0.0.1` with a random port (`directIngressDeps`). That entrance never opens without a token, serves only `/ws`, and counts every caller as remote. It is not the bridge's own port, where a loopback address can mean "this computer".
4. Signing a device out closes its inner socket, and that closes the channel with the same code (`4401`). Cloudflare Access is checked only at the offer, so a connection lives one hour at most; the page renews after 50 minutes.
5. The page starts on the domain and looks for a direct path 1.5 s after its first connection. It moves only when nothing is waiting for an answer (`BridgeClient.moveTo`), and only for a clear gain over the domain, because a VPN may itself go through a distant relay.
6. Real network addresses rank above VPN ones (`lanFirst`). Names ending in `.local` are dropped from the offer, so the bridge never sends mDNS.
7. The page beats once a second and gives a silent line 3 s, or 0.8 s when the browser reports a network change. A message cut off is sent again with the same `once`.
8. A search that found nothing is not repeated until the network changes or the page returns to the foreground.
9. `bridgeFetch`, pictures and previews stay on the domain. Sign-in must: over the inner entrance every caller has the same address, and the lockout per IP would stop working.
10. `web.directLink` unset means on, except where the system would ask (`asksOnThisComputer`): Windows, macOS 15+ when started by launchd or Rove Desktop, and a macOS firewall that has not allowed this program.

## Consequences

`navigator.permissions` answers `prompt` for local network access in Chrome today although WebRTC does not ask, so the page can only respect `denied`. If Chrome starts asking for WebRTC, a page may show that question once.

`werift` has one maintainer. It is loaded only when the first offer is accepted.
