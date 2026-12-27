package bots

import (
	"slices"
	"strings"
	"time"

	"rove-native/internal/i18n"
)

const (
	pnRecentReport = 24 * time.Hour
	pnHoldFor      = 2500 * time.Millisecond
)

type pnWorkers struct {
	family, active, needs, stopped, finished []Task
}

func pnIsWaiting(row Task) bool { return row.RowStatus != nil && row.RowStatus.Kind == "needs-input" }

func pnReportedRecently(row Task, now time.Time) bool {
	if row.Archived || row.Deleting || row.Status == "canceled" || row.Report == nil || strings.TrimSpace(row.Report.Summary) == "" {
		return false
	}
	at, err := time.Parse(time.RFC3339Nano, row.Report.At)
	return err == nil && now.Sub(at) < pnRecentReport
}

func pnSplit(bot Task, tasks []Task, gates []Gate, now time.Time) pnWorkers {
	w := pnWorkers{family: BotFamily(bot, tasks)}
	gated := map[string]bool{}
	for _, g := range openAsks(bot, tasks, gates) {
		gated[g.TaskID] = true
	}
	for _, row := range w.family {
		switch {
		case isConversation(row):
		case isLiving(row) && isRunning(row):
			w.active = append(w.active, row)
		case isLiving(row) && (isError(row) || pnIsWaiting(row) && !gated[row.ID]):
			w.needs = append(w.needs, row)
		case pnReportedRecently(row, now):
			w.finished = append(w.finished, row)
		case isLiving(row) && !isError(row) && !pnIsWaiting(row) && !(row.PR != nil && row.PR.Lifecycle == "merged"):
			w.stopped = append(w.stopped, row)
		}
	}
	slices.SortStableFunc(w.finished, func(a, b Task) int { return strings.Compare(b.Report.At, a.Report.At) })
	return w
}

type pnHold struct {
	seen  map[string]bool
	until map[string]time.Time
	fresh map[string]time.Time
	init  bool
}

func (h *pnHold) step(w pnWorkers, now time.Time) (visible []Task, ids map[string]bool, next time.Time) {
	active := map[string]bool{}
	for _, r := range w.active {
		active[r.ID] = true
	}
	family := map[string]Task{}
	for _, r := range w.family {
		family[r.ID] = r
	}
	until := map[string]time.Time{}
	for id := range h.seen {
		if active[id] {
			continue
		}
		r, ok := family[id]
		if !ok || !isLiving(r) || r.PR != nil && r.PR.Lifecycle == "merged" || pnIsWaiting(r) || isError(r) {
			continue
		}
		deadline, ok := h.until[id]
		if !ok {
			deadline = now.Add(pnHoldFor)
		}
		if !deadline.After(now) {
			continue
		}
		until[id] = deadline
		if next.IsZero() || deadline.Before(next) {
			next = deadline
		}
	}
	ids = map[string]bool{}
	for id := range active {
		ids[id] = true
	}
	for id := range until {
		ids[id] = true
	}
	if h.fresh == nil {
		h.fresh = map[string]time.Time{}
	}
	if h.init {
		for id := range active {
			if !h.seen[id] {
				h.fresh[id] = now.Add(2600 * time.Millisecond)
			}
		}
	}
	for id, exp := range h.fresh {
		if !exp.After(now) {
			delete(h.fresh, id)
		}
	}
	h.seen, h.until, h.init = ids, until, true
	for _, r := range w.family {
		if ids[r.ID] {
			visible = append(visible, r)
		}
	}
	return
}

func pnWorkerPR(row Task) int {
	if row.PR != nil && row.PR.Number != 0 {
		return row.PR.Number
	}
	for _, pr := range row.SessionPRs {
		if pr.Lifecycle != "merged" && pr.Lifecycle != "closed" && pr.Number != 0 {
			return pr.Number
		}
	}
	return 0
}

func pnAttentionLabel(st *Status) string {
	reason := ""
	if st != nil {
		reason = st.Reason
	}
	switch reason {
	case "rate_limited":
		if st.AutoResumes {
			return i18n.T("botpanel.autoResume")
		}
		return i18n.T("botpanel.rateLimited")
	case "dead":
		return i18n.T("botpanel.dead")
	case "restored":
		return i18n.T("botpanel.restored")
	case "delete_failed":
		return i18n.T("botpanel.deleteFailed")
	}
	return i18n.T("botpanel.stateError")
}

func pnErrorBadge(row Task) (label string, warning bool, ok bool) {
	if isRunning(row) || !isError(row) {
		return "", false, false
	}
	st := row.RowStatus
	warn := st != nil && (st.Reason == "restored" || st.Reason == "rate_limited" && st.AutoResumes)
	return pnAttentionLabel(st), warn, true
}

func pnParseTime(iso string) (time.Time, bool) {
	t, err := time.Parse(time.RFC3339Nano, iso)
	return t.Local(), err == nil
}

func pnZH() bool { return i18n.Peek("botpanel.cancel") == "取消" }

func pnDay(t, now time.Time) string {
	if pnZH() {
		if t.Year() != now.Year() {
			return t.Format("2006年1月2日")
		}
		return t.Format("1月2日")
	}
	if t.Year() != now.Year() {
		return t.Format("Jan 2, 2006")
	}
	return t.Format("Jan 2")
}

func pnNextLabel(at, now time.Time) string {
	ms := at.Sub(now)
	clock := at.Format("15:04")
	switch {
	case ms < 24*time.Hour:
		return clock
	case ms >= 180*24*time.Hour:
		return pnDay(at, now) + " " + clock
	case ms < 6*24*time.Hour:
		day := at.Format("Mon")
		if pnZH() {
			day = []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[at.Weekday()]
		}
		return day + " " + clock
	}
	return pnDay(at, now) + " " + clock
}
