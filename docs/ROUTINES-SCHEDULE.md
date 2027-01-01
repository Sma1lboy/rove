# Schedules and missed runs

Routines run on five-field cron schedules in the daemon host's local time, and one-off sessions can be scheduled to start later.

![After daemon downtime, older missed occurrences record skipped_missed while only the most recent one within the grace window runs](assets/automation/routines-schedule.svg)

## Schedule syntax

Five-field cron in the **daemon host's local time** (minute, hour, day of month, month, day of week `0-7` or `SUN-SAT`):

| Expression | Fires |
|---|---|
| `0 3 * * *` | Every day at 03:00 |
| `0 9 * * MON-FRI` | Weekdays at 09:00 |
| `0 4 * * MON` | Mondays at 04:00 |
| `*/30 * * * *` | Every 30 minutes |

When both day-of-month and weekday are set, either match triggers (Vixie cron).

In the night the clock goes back, a schedule whose hour field starts with `*` keeps running through the repeated hour. A schedule with a fixed hour runs once.

## Start a session later

In the web client's **New session**, open **Advanced** (the sliders) → **Start later**, enter a time (`22:30`, `9pm`, `tomorrow 9:00`, `+30m`, `+2h`), and click **Start later**. Nothing is created until that time. Pending starts appear under **Later** on the Routines page with a **Cancel** button.

## Missed runs and limits

- Schedules persist on disk. After downtime, only the **most recent** missed occurrence runs, and only within `--grace` minutes; older runs record `skipped_missed`.
- Pausing suppresses runs without recording `skipped_missed`.
- Limits: schedules use host local time (no timezone field), no per-run cost attribution, and no remote/SSH execution target.
