---
"@sma1lboy/rove": patch
---

[web] Chat Markdown is now rendered by react-markdown with GFM instead of a hand-written parser, so strikethrough, escapes, nested lists, lists inside quotes, tables without outer pipes and `[text](url (with) parens)` links come out right, and Chinese bold like `这是**重点。**后面继续` closes properly. Raw HTML still shows as text, images show as links, and a bare address stops before following Chinese text.
