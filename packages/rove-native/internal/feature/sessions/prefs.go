package sessions

import (
	"sync"

	"rove-native/internal/state"
)

type GroupMode string

const (
	GroupProject GroupMode = "project"
	GroupState   GroupMode = "state"
	GroupLatest  GroupMode = "latest"
)

var sortOrder = []SortMode{SortActivity, SortRecent, SortAttention, SortName, SortDefault}
var groupOrder = []GroupMode{GroupProject, GroupState, GroupLatest}

type sessionModes struct {
	sort  SortMode
	group GroupMode
}

var (
	modesMu  sync.Mutex
	appModes = map[*state.App]sessionModes{}
)

func modesFor(app *state.App) sessionModes {
	modesMu.Lock()
	defer modesMu.Unlock()
	m, ok := appModes[app]
	if !ok {
		return sessionModes{sort: SortRecent, group: GroupProject}
	}
	return m
}

func setModes(app *state.App, sort SortMode, group GroupMode) {
	modesMu.Lock()
	defer modesMu.Unlock()
	cur := appModes[app]
	if sort == "" {
		sort = cur.sort
	}
	if group == "" {
		group = cur.group
	}
	appModes[app] = sessionModes{sort: sort, group: group}
}
