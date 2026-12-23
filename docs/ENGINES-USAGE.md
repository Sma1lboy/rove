# Token use and cost

The Usage page shows how many tokens your agents used, an estimate of what that costs, and what each merged session cost you.

![The Stats view of the Usage page: tokens, estimated cost and active days for the last 42 days, a daily heat map, the token mix, and use per engine and per day](assets/clients/web-usage-stats.png)

In the browser, click the quota bar at the bottom of the sidebar, then **Open usage**. You can also type "usage" in the command palette.

**All costs are estimates at public list prices.** They are not your bill. On a subscription you pay the plan price instead.

## Two views

| View | Covers | Shows |
|---|---|---|
| **Receipt** | Turns Rove recorded in the last 14 days. **By session** reads engine logs for today or the last 7 days | Tokens per day and model, use per session, and quota |
| **Stats** | Every engine log on this computer, last 42 days | Tokens, cost, active days, use per engine |

Stats reads the logs of Claude Code, Codex, OpenCode, Pi and OMP, including work you did outside Rove. Stats opens only in a browser on the same computer, not through a tunnel or the relay.

## Which sessions used the most

**By session** on the Receipt ranks sessions by their share of each engine's use, for today or the last 7 days. Sessions that another session started are grouped under it. Click a session to open it.

By session counts cached tokens, and each engine's total for today or the last 7 days matches Stats for the same days. The Receipt's total, chart and model list count input and output tokens from the latest 500 turns at most, recorded in the last 14 days.

The share is an estimate, because engines don't publish how use counts toward a quota. It counts a cache read as 0.2 and output as 4.

Rove reads these figures from the engine logs on this computer, so three things can be missing:

- **Unmatched** covers deleted sessions, work outside Rove and logs that don't name a session. All OpenCode use is listed here, and some Pi and OMP use can be.
- Engines whose logs Rove can't read are named under the list.
- Sessions running on another machine are not included.

By session also works on your phone. It needs an up-to-date Rove on your computer, and until then the page shows a line asking you to update. Rove sends the totals with each session's id, and the app matches the ids to the session names it already has. The totals carry no titles, paths or conversation text.

## Cost per merged session

This section of the Receipt adds up everything your finished sessions spent and divides it by the number that merged. Sessions you closed or gave up count too, so the figure goes up when work is thrown away.

The same numbers from a shell:

```bash
rove api digest --since-days 14 --pretty
```

Add `--repo "$PWD"` for one repository. Sessions still count after you delete them.

## What is left out

- Models without a known price are listed as unpriced. They are not counted as free.
- The Receipt covers Claude Code and Codex turns. Engines Rove cannot measure are named at the bottom.

## See also

- [Quota across accounts](ENGINES-QUOTA.md)
- [Read verbs](API-READ.md): every field of `digest` and `agent-turns`
