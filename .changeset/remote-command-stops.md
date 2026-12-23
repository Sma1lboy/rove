---
"@sma1lboy/rove": patch
---

[daemon] In a project opened over ssh, a search or git command that is stopped, times out or loses its connection now ends on the other computer too. Before, it kept running there: a text search with no match went on until it had read every file.
