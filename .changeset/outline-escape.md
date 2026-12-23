---
"@sma1lboy/rove": patch
---

[web] Escape closes a document's outline and its find bar while the cursor is in the text, and the cursor stays where it was. Before, nothing happened. A slash word that matches no block, such as `/usr`, no longer takes Escape and the arrow keys.
