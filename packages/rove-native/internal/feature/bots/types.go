package bots

import (
	"rove-native/internal/avatar"
	"rove-native/internal/state"
)

type Status struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	AutoResumes bool    `json:"autoResumes"`
	Since       float64 `json:"since"`
}

type TabStatus struct {
	Kind  string `json:"kind"`
	Pane  string `json:"pane"`
	Alive bool   `json:"alive"`
}

type Engine struct {
	ID   *string `json:"id"`
	Name string  `json:"name"`
}

func (e *Engine) IDValue() string {
	if e == nil || e.ID == nil {
		return ""
	}
	return *e.ID
}

type Report struct {
	Summary string `json:"summary"`
	At      string `json:"at"`
}

type Changes struct {
	Added      int  `json:"added"`
	Deleted    int  `json:"deleted"`
	Unreadable bool `json:"unreadable"`
}

type BotSaid struct {
	Text  string `json:"text"`
	From  string `json:"from"`
	Fresh bool   `json:"fresh"`
	Quiet bool   `json:"quiet"`
}

type Task struct {
	ID               string               `json:"id"`
	Title            string               `json:"title"`
	Label            string               `json:"label"`
	Branch           string               `json:"branch"`
	Repo             string               `json:"repo"`
	RepoID           string               `json:"repoId"`
	Kind             string               `json:"kind"`
	Status           string               `json:"status"`
	Group            string               `json:"group"`
	Connector        string               `json:"connector"`
	Model            string               `json:"model"`
	RowStatus        *Status              `json:"rowStatus"`
	TabStatus        map[string]TabStatus `json:"tabStatus"`
	Engine           *Engine              `json:"engine"`
	Report           *Report              `json:"report"`
	Changes          *Changes             `json:"changes"`
	BotSaid          *BotSaid             `json:"botSaid"`
	Deleting         bool                 `json:"deleting"`
	Pinned           bool                 `json:"pinned"`
	Machine          *state.Machine       `json:"machine"`
	Archived         bool                 `json:"archived"`
	Routine          bool                 `json:"routine"`
	NoProject        bool                 `json:"noProject"`
	InboxBot         bool                 `json:"inboxBot"`
	ParentTaskID     string               `json:"parentTaskId"`
	DispatcherTaskID string               `json:"dispatcherTaskId"`
	CreatedAt        string               `json:"createdAt"`
	UpdatedAt        string               `json:"updatedAt"`
	PR               *state.TaskPR        `json:"pr"`
	SessionPRs       []state.TaskPR       `json:"sessionPrs"`
}

func (t Task) Name() string {
	if t.Label != "" {
		return t.Label
	}
	return t.Title
}

type Gate struct {
	ID          string       `json:"id"`
	TaskID      string       `json:"taskId"`
	TabID       string       `json:"tabId"`
	Status      string       `json:"status"`
	Question    string       `json:"question"`
	Context     string       `json:"context"`
	Options     []GateOption `json:"options"`
	Recommended string       `json:"recommended"`
	Group       string       `json:"group"`
	Held        bool         `json:"held"`
	CreatedAt   string       `json:"createdAt"`
	Look        *avatar.Look `json:"look"`
}

type GateOption struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type Payload struct {
	Rev       int         `json:"rev"`
	Tasks     []Task      `json:"tasks"`
	Archived  []Task      `json:"archived"`
	Gates     []Gate      `json:"gates"`
	Attention []Attention `json:"attention"`
}

type Attention struct {
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
	State  string `json:"state"`
	Later  bool   `json:"later"`
}

type EnginesInfo struct {
	Engines       []string            `json:"engines"`
	DefaultEngine string              `json:"defaultEngine"`
	Magpie        MagpieInfo          `json:"magpie"`
	EffortLevels  map[string][]string `json:"effortLevels"`
}

type MagpieInfo struct {
	Ready  bool          `json:"ready"`
	Reason string        `json:"reason"`
	Models []MagpieModel `json:"models"`
}

type MagpieModel struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Name  string `json:"name"`
}

type PastSession struct {
	SessionID string  `json:"sessionId"`
	Engine    string  `json:"engine"`
	At        float64 `json:"at"`
	Said      string  `json:"said"`
	Current   bool    `json:"current"`
	Model     string  `json:"model"`
	Blocked   string  `json:"blocked"`
	Why       string  `json:"why"`
}
