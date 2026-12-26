package sessions

import (
	"strconv"
	"strings"
	"time"

	"rove-native/internal/state"
	"rove-native/internal/statusdots"
)

func projectStamp(t state.Task) int64 {
	raw := t.UpdatedAt
	if raw == "" {
		raw = t.CreatedAt
	}
	if raw == "" {
		return 0
	}
	if ts, err := time.Parse(time.RFC3339Nano, raw); err == nil {
		return ts.UnixMilli()
	}
	if ts, err := time.Parse(time.RFC3339, raw); err == nil {
		return ts.UnixMilli()
	}
	return 0
}

func projectAge(stamp int64) string {
	if stamp <= 0 {
		return ""
	}
	ms := time.Now().UnixMilli() - stamp
	if ms < 0 {
		ms = 0
	}
	minutes := ms / 60000
	hours := minutes / 60
	days := hours / 24
	switch {
	case minutes < 1:
		return strconv.FormatInt(ms/1000, 10) + "s"
	case hours < 1:
		return strconv.FormatInt(minutes, 10) + "m"
	case days < 1:
		return strconv.FormatInt(hours, 10) + "h"
	}
	return strconv.FormatInt(days, 10) + "d"
}

func projectMatches(t state.Task, needle string) bool {
	if needle == "" {
		return true
	}
	for _, field := range []string{t.Name(), t.Branch, t.Repo} {
		if strings.Contains(strings.ToLower(field), needle) {
			return true
		}
	}
	return false
}

func taskLookOf(t state.Task) Look {
	if r := t.RowStatus; r != nil {
		return statusdots.LookOf(r.Kind, r.Reason, r.AutoResumes)
	}
	return LookIdle
}
