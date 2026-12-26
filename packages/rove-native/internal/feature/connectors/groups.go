package connectors

import (
	"slices"
	"strconv"
)

var allRows = []string{"github", "phone", "lark", "weixin", "e2b", "machines", "inbox", "mcp"}

type connectorGroup struct {
	ID    string
	Items []string
}

func groupConnectors(rows []string, on map[string]*bool) []connectorGroup {
	connected := make([]string, 0, len(rows))
	for _, id := range rows {
		if on[id] != nil && *on[id] {
			connected = append(connected, id)
		}
	}
	lead := make([]string, 0, 4)
	if len(connected) > 0 {
		for _, id := range rows {
			if on[id] != nil && !*on[id] {
				lead = append(lead, id)
				if len(lead) == 2 {
					break
				}
			}
		}
	} else {
		for _, id := range rows {
			if slices.Index(allRows, id) < 4 {
				lead = append(lead, id)
			}
		}
	}
	more := make([]string, 0, len(rows))
	for _, id := range rows {
		if slices.Contains(connected, id) || slices.Contains(lead, id) {
			continue
		}
		more = append(more, id)
	}
	groups := []connectorGroup{
		{ID: "connected", Items: connected},
		{ID: "start", Items: lead},
		{ID: "more", Items: more},
	}
	if len(connected) > 0 {
		groups[1].ID = "next"
	}
	out := groups[:0]
	for _, g := range groups {
		if len(g.Items) > 0 {
			out = append(out, g)
		}
	}
	return out
}

func firstConnector(on map[string]*bool) string {
	if on["github"] != nil && *on["github"] && on["phone"] != nil && !*on["phone"] {
		return "phone"
	}
	return "github"
}

func connectorOf(focus string) string {
	if focus == "chat" {
		return "lark"
	}
	if slices.Contains(allRows, focus) {
		return focus
	}
	return ""
}

const (
	markLoading   = "loading"
	markSame      = "same"
	markDifferent = "different"
	markSignedOut = "signedOut"
	markNoGh      = "noGh"
	markOutdated  = "outdated"
	markOffline   = "offline"
	markDenied    = "denied"
	markFailed    = "failed"
)

func markOf(probe *githubProbe, machineState, rove string) string {
	if machineState == "offline" {
		return markOffline
	}
	if machineState == "unsupported" || machineState == "mismatch" {
		return markOutdated
	}
	if probe == nil {
		return markLoading
	}
	if probe.Status == nil {
		switch probe.Reason {
		case "offline", "outdated", "denied":
			return probe.Reason
		}
		return markFailed
	}
	status := probe.Status
	if status.Gh == nil || *status.Gh == "" {
		return markNoGh
	}
	if status.Account == nil || *status.Account == "" {
		return markSignedOut
	}
	if *status.Account == rove {
		return markSame
	}
	return markDifferent
}

func markKey(mark string) string {
	switch mark {
	case markSame:
		return "connectors.githubMarkSame"
	case markDifferent:
		return "connectors.githubMarkDifferent"
	case markSignedOut:
		return "connectors.githubMarkSignedOut"
	case markNoGh:
		return "connectors.githubMarkNoGh"
	case markOutdated:
		return "connectors.githubMarkOutdated"
	case markOffline:
		return "connectors.githubMarkOffline"
	case markDenied:
		return "connectors.githubMarkDenied"
	case markFailed:
		return "connectors.githubMarkFailed"
	case markLoading:
		return "connectors.githubMarkLoading"
	}
	return "connectors.githubMarkFailed"
}

func loginBusy(status *githubStatus) bool {
	return status != nil && status.Login != nil && (status.Login.State == "pending" || status.Login.State == "syncing")
}

func chatHealth(row *chatStatus) (stateKey, fixKey string, down bool) {
	if row == nil || !row.Connected || row.Health == nil {
		return "", "", false
	}
	stateKey = "connectors.chat.state." + row.Health.State
	if row.Health.State == "down" {
		fixKey = "connectors.chat.fix." + row.Health.Fault
		down = true
	}
	return stateKey, fixKey, down
}

func chatRow(rows []chatStatus, id string) *chatStatus {
	for i := range rows {
		if rows[i].ID == id {
			return &rows[i]
		}
	}
	return nil
}

func rateText(perSecond float64) string {
	switch {
	case perSecond >= 1:
		return trimFloat(perSecond) + "/s"
	case perSecond*60 >= 1:
		return trimFloat(perSecond*60) + "/m"
	default:
		return trimFloat(perSecond*3600) + "/h"
	}
}

func trimFloat(v float64) string {
	return strconv.FormatFloat(v, 'f', -1, 64)
}
