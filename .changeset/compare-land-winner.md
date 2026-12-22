---
"@sma1lboy/rove": patch
---

[web] On the Compare page, **Land this one** merges the attempt you pick and archives the others in one confirmation. The others are archived only after the merge succeeds, and any that could not be archived are named with the reason. Each attempt also shows its PR checks and its latest `rove api verify` verdict, marked outdated when the code has changed since the review.
