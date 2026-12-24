---
"@sma1lboy/rove": patch
---

[web] A local page previewed from another device over plain http now opens on a port of its own (27800-28799). Allow those ports in that computer's firewall. On your own https domain, `rove --web --preview-host 'preview-*.example.com'` gives each preview a name of its own. When a preview has no address of its own (a domain with one host name, or the relay), preview only pages you trust.
