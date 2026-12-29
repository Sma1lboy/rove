---
"@sma1lboy/rove": patch
---

[web] **Add to chat** on a marked-up page now sends the part you drew on instead of the whole screen: the rows from your first mark to your last with a little around them, across the page's width. Marks that run longer than a screen become one long picture, marks far apart become separate pictures, and a page with no marks is still sent whole. A note typed at the top edge of a wide table no longer disappears from the page and from the pictures. A local page with no `<html>` tag is no longer drawn in quirks mode when opened through Rove's proxy.
