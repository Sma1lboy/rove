---
"@sma1lboy/rove": patch
---

[daemon] PR status polling for open PRs now shares one ETag-conditional `gh api` list per GitHub repo instead of a `gh pr list` per session, and re-reads a PR's checks and review only when its head moved or something is still pending. Unchanged repos answer 304 and cost no API quota; non-github.com remotes and failed lists fall back to the old per-branch lookup.
