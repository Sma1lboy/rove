package files

import (
	"fmt"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type checkLog struct {
	open    bool
	loading bool
	tail    string
	msg     string
}

const (
	toneSuccess = iota
	toneWarning
	toneAttention
	toneMuted
)

func (m *Model) ensureChecks(s *session) {
	if s.checksLoaded || s.checksBusy {
		return
	}
	m.loadChecks(s, false)
}

func (m *Model) loadChecks(s *session, fresh bool) {
	if s.checksBusy {
		return
	}
	s.checksBusy = true
	id := s.id
	var reply prChecksReply
	m.async(func() error {
		args := map[string]any{"taskId": id}
		if fresh {
			args["fresh"] = true
		}
		return m.do("pr.checks", args, &reply)
	}, func(err error) {
		s.checksBusy = false
		had := s.checks != nil && s.checks.Outcome == "ok"
		if had && (err != nil || reply.Outcome == "unavailable") {
			why := reply.Detail
			if err != nil {
				why = kit.ErrorText(err)
			}
			kit.Toast(m.ctx, "", fmt.Sprintf(i18n.Peek("files.checksUnavailable"), why))
			m.bump(s)
			return
		}
		if err != nil {
			s.checksErr = kit.ErrorText(err)
			m.bump(s)
			return
		}
		s.checksErr = ""
		s.checksLoaded = true
		r := reply
		s.checks = &r
		m.bump(s)
	})
}

func checkLogKey(ck prCheck) string {
	run := ""
	if ck.RunID != nil {
		run = *ck.RunID
	}
	return run + ":" + ck.Name
}

func (m *Model) toggleCheckLog(s *session, ck prCheck) {
	if ck.RunID == nil || *ck.RunID == "" {
		return
	}
	if s.logs == nil {
		s.logs = map[string]*checkLog{}
	}
	key := checkLogKey(ck)
	entry := s.logs[key]
	if entry == nil {
		entry = &checkLog{}
		s.logs[key] = entry
	}
	if entry.open {
		entry.open = false
		m.bump(s)
		return
	}
	entry.open = true
	if entry.loading || entry.tail != "" {
		m.bump(s)
		return
	}
	entry.loading, entry.msg = true, ""
	m.bump(s)
	id, runID, job := s.id, *ck.RunID, ck.Name
	var reply prCheckLogReply
	m.async(func() error {
		return m.do("pr.checkLog", map[string]any{"taskId": id, "runId": runID, "job": job}, &reply)
	}, func(err error) {
		entry.loading = false
		switch {
		case err != nil:
			entry.msg = fmt.Sprintf(i18n.Peek("files.checksLogUnavailable"), kit.ErrorText(err))
		case reply.Outcome == "ok":
			entry.tail = reply.Tail
		case reply.Outcome == "unavailable":
			entry.msg = fmt.Sprintf(i18n.Peek("files.checksLogUnavailable"), reply.Detail)
		default:
			entry.msg = i18n.Peek("files.checksNoLog")
		}
		m.bump(s)
	})
}

func checkCounts(checks []prCheck) (fail, pending, pass, skipped int) {
	for _, c := range checks {
		switch c.State {
		case "fail":
			fail++
		case "pending":
			pending++
		case "pass":
			pass++
		case "skipped":
			skipped++
		}
	}
	return
}

func formatDuration(ms int64) string {
	s := ms / 1000
	if s < 0 {
		s = 0
	}
	if s < 60 {
		return fmt.Sprintf("%ds", s)
	}
	m := s / 60
	if m < 60 {
		return fmt.Sprintf("%dm%02ds", m, s%60)
	}
	return fmt.Sprintf("%dh%02dm", m/60, m%60)
}

func agoText(at, now int64) string {
	d := now - at
	if d < 0 {
		d = 0
	}
	secs := d / 1000
	switch {
	case secs < 45:
		return i18n.Peek("files.justNow")
	case secs < 45*60:
		return fmt.Sprintf(i18n.Peek("files.agoMinutes"), secs/60)
	case secs < 22*3600:
		return fmt.Sprintf(i18n.Peek("files.agoHours"), secs/3600)
	default:
		return fmt.Sprintf(i18n.Peek("files.agoDays"), secs/86400)
	}
}

func checkTiming(ck prCheck, now int64) string {
	if ck.State == "pending" {
		if ck.StartedAt != nil {
			return fmt.Sprintf(i18n.Peek("files.checksRunningFor"), formatDuration(now-*ck.StartedAt))
		}
		return ""
	}
	out := ""
	if ck.DurationMs != nil {
		out = formatDuration(*ck.DurationMs)
	}
	if ck.CompletedAt != nil {
		ago := agoText(*ck.CompletedAt, now)
		if out != "" {
			out += " · "
		}
		out += ago
	}
	return out
}

type mergePart struct {
	key  string
	tone int
}

func mergeParts(r prChecksReply) []mergePart {
	var parts []mergePart
	state := upper(r.MergeState)
	switch {
	case r.Draft:
		parts = append(parts, mergePart{"files.mergeDraft", toneWarning})
	}
	switch {
	case upper(r.Mergeable) == "CONFLICTING" || state == "DIRTY":
		parts = append(parts, mergePart{"files.mergeConflicts", toneAttention})
	case state == "BEHIND":
		parts = append(parts, mergePart{"files.mergeBehind", toneWarning})
	case state == "UNSTABLE":
		parts = append(parts, mergePart{"files.mergeUnstable", toneWarning})
	case state == "BLOCKED":
		parts = append(parts, mergePart{"files.mergeBlocked", toneWarning})
	case state == "CLEAN" && !r.Draft:
		parts = append(parts, mergePart{"files.mergeClean", toneSuccess})
	}
	switch upper(r.Review) {
	case "APPROVED":
		parts = append(parts, mergePart{"files.mergeApproved", toneSuccess})
	case "CHANGES_REQUESTED":
		parts = append(parts, mergePart{"files.mergeChanges", toneAttention})
	case "REVIEW_REQUIRED":
		parts = append(parts, mergePart{"files.mergeReviewRequired", toneWarning})
	}
	return parts
}

func upper(s string) string {
	b := []byte(s)
	for i, c := range b {
		if c >= 'a' && c <= 'z' {
			b[i] = c - 'a' + 'A'
		}
	}
	return string(b)
}

func (m *Model) checksNow() int64 {
	if m.ctx != nil {
		return m.ctx.Now().UnixMilli()
	}
	return time.Now().UnixMilli()
}
