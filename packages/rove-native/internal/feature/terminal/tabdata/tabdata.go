// Package tabdata is the task.tabs reply that the workspace and the terminal both read.
package tabdata

import (
	"context"
	"errors"
	"slices"

	"rove-native/internal/bridge"
)

type StartFailure struct {
	Cause  string `json:"cause"`
	Engine string `json:"engine"`
	Output string `json:"output"`
	Fix    string `json:"fix"`
}

type TabExit struct {
	Code    *int          `json:"code"`
	Signal  string        `json:"signal"`
	Failure *StartFailure `json:"failure"`
}

type TabStatus struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	State       string  `json:"state"`
	Since       float64 `json:"since"`
	Alive       bool    `json:"alive"`
	Restored    bool    `json:"restored"`
	Tracked     bool    `json:"tracked"`
	Engine      string  `json:"engine"`
	Queue       string  `json:"queue"`
	Pane        string  `json:"pane"`
	AutoResumes bool    `json:"autoResumes"`
}

type SplitNode struct {
	Kind        string      `json:"kind"`
	ID          string      `json:"id"`
	Title       string      `json:"title"`
	Own         bool        `json:"own"`
	EngineName  string      `json:"engineName"`
	Orientation string      `json:"orientation"`
	Children    []SplitNode `json:"children"`
}

type SplitView struct {
	Root         SplitNode `json:"root"`
	ActiveLeafID string    `json:"activeLeafId"`
}

type Tab struct {
	Index          int        `json:"-"`
	ID             string     `json:"id"`
	Kind           string     `json:"kind"`
	Title          string     `json:"title"`
	EngineName     string     `json:"engineName"`
	EngineProtocol string     `json:"engineProtocol"`
	Alive          *bool      `json:"alive"`
	EngineAlive    *bool      `json:"engineAlive"`
	Split          *SplitView `json:"split"`
	Exit           *TabExit   `json:"exit"`
	Status         *TabStatus `json:"status"`
	ViewOf         string     `json:"viewOf"`
	Conversation   string     `json:"conversation"`
}

type Reply struct {
	Tabs []Tab `json:"tabs"`
}

// Indexed numbers the tabs in the order the bridge listed them.
func (r Reply) Indexed() []Tab {
	for i := range r.Tabs {
		r.Tabs[i].Index = i
	}
	return r.Tabs
}

func LeavesOf(root SplitNode) []SplitNode {
	if root.Kind == "leaf" {
		return []SplitNode{root}
	}
	var out []SplitNode
	for _, c := range root.Children {
		out = append(out, LeavesOf(c)...)
	}
	return out
}

func (t Tab) Leaves() []SplitNode {
	if t.Split == nil {
		return nil
	}
	return LeavesOf(t.Split.Root)
}

func (t Tab) IsSplit() bool { return len(t.Leaves()) > 1 }

// HasLeaf reports whether the pane is still in the tab; an unsplit tab is its own leaf-1.
func (t Tab) HasLeaf(id string) bool {
	if id == "" {
		id = "leaf-1"
	}
	if t.Split == nil {
		return id == "leaf-1"
	}
	return slices.ContainsFunc(t.Leaves(), func(l SplitNode) bool { return l.ID == id })
}

func (t Tab) HasLivePane() bool {
	if t.Alive == nil || *t.Alive {
		return true
	}
	return slices.ContainsFunc(t.Leaves(), func(l SplitNode) bool { return !l.Own })
}

func ptrEqual[T comparable](a, b *T) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func sameNode(a, b SplitNode) bool {
	return a.Kind == b.Kind && a.ID == b.ID && a.Title == b.Title && a.Own == b.Own &&
		a.EngineName == b.EngineName && a.Orientation == b.Orientation && slices.EqualFunc(a.Children, b.Children, sameNode)
}

func sameSplit(a, b *SplitView) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.ActiveLeafID == b.ActiveLeafID && sameNode(a.Root, b.Root)
}

func sameExit(a, b *TabExit) bool {
	if a == nil || b == nil {
		return a == b
	}
	return a.Signal == b.Signal && ptrEqual(a.Code, b.Code) && ptrEqual(a.Failure, b.Failure)
}

func Same(a, b Tab) bool {
	return a.Index == b.Index && a.ID == b.ID && a.Kind == b.Kind && a.Title == b.Title &&
		a.EngineName == b.EngineName && a.EngineProtocol == b.EngineProtocol &&
		ptrEqual(a.Alive, b.Alive) && ptrEqual(a.EngineAlive, b.EngineAlive) &&
		a.ViewOf == b.ViewOf && a.Conversation == b.Conversation &&
		sameSplit(a.Split, b.Split) && sameExit(a.Exit, b.Exit) && ptrEqual(a.Status, b.Status)
}

func Equal(a, b []Tab) bool { return slices.EqualFunc(a, b, Same) }

func ErrorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return "timeout"
	}
	if err == nil {
		return ""
	}
	return err.Error()
}

func APICode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}
