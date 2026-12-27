package state

import (
	"encoding/json"

	"rove-native/internal/bridge"
)

type Status struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	AutoResumes bool    `json:"autoResumes"`
	Since       float64 `json:"since"`
}

type TabStatus struct {
	Kind        string  `json:"kind"`
	Pane        string  `json:"pane"`
	Alive       bool    `json:"alive"`
	State       string  `json:"state"`
	Reason      string  `json:"reason"`
	Since       float64 `json:"since"`
	AutoResumes bool    `json:"autoResumes"`
}

type Engine struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Protocol string `json:"protocol"`
}

type Report struct {
	Summary string `json:"summary"`
	At      string `json:"at"`
}

type Changes struct {
	Added      int    `json:"added"`
	Deleted    int    `json:"deleted"`
	Unreadable bool   `json:"unreadable"`
	Head       string `json:"head"`
	Ahead      int    `json:"ahead"`
	Behind     int    `json:"behind"`
}

type BotSaid struct {
	Text  string `json:"text"`
	From  string `json:"from"`
	Fresh bool   `json:"fresh"`
	Quiet bool   `json:"quiet"`
}

type AutoFixCi struct {
	Attempts int  `json:"attempts"`
	Stopped  bool `json:"stopped"`
}

type Machine struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Stale bool   `json:"stale"`
}

type TaskPR struct {
	Number         int    `json:"number"`
	URL            string `json:"url"`
	Title          string `json:"title"`
	Additions      int    `json:"additions"`
	Deletions      int    `json:"deletions"`
	Lifecycle      string `json:"lifecycle"`
	CheckState     string `json:"checkState"`
	ReviewDecision string `json:"reviewDecision"`
	Mergeable      string `json:"mergeable"`
	MergeState     string `json:"mergeState"`
	BaseRef        string `json:"baseRef"`
	HeadSHA        string `json:"headSha"`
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
	Rank             float64              `json:"rank"`
	Order            *float64             `json:"order"`
	Pinned           bool                 `json:"pinned"`
	InboxBot         bool                 `json:"inboxBot"`
	Routine          bool                 `json:"routine"`
	Archived         bool                 `json:"archived"`
	WorktreeRemoved  bool                 `json:"worktreeRemoved"`
	NoWorktree       bool                 `json:"noWorktree"`
	NoProject        bool                 `json:"noProject"`
	Activity         *bridge.Activity     `json:"activity"`
	RowStatus        *Status              `json:"rowStatus"`
	Connector        string               `json:"connector"`
	Model            string               `json:"model"`
	TabStatus        map[string]TabStatus `json:"tabStatus"`
	Engine           *Engine              `json:"engine"`
	Report           *Report              `json:"report"`
	Changes          *Changes             `json:"changes"`
	BotSaid          *BotSaid             `json:"botSaid"`
	HasPrompt        bool                 `json:"hasPrompt"`
	PrChipStale      bool                 `json:"prChipStale"`
	Deleting         bool                 `json:"deleting"`
	WorkspaceOn      string               `json:"workspaceOn"`
	OwnsBranch       *bool                `json:"ownsBranch"`
	Muted            bool                 `json:"muted"`
	ParentTaskID     string               `json:"parentTaskId"`
	DispatcherTaskID string               `json:"dispatcherTaskId"`
	Machine          *Machine             `json:"machine"`
	BaseRef          string               `json:"baseRef"`
	SharesWorkspace  string               `json:"sharesWorkspaceOf"`
	Workspace        string               `json:"workspace"`
	AutoFixCi        *AutoFixCi           `json:"autoFixCi"`
	GroupID          string               `json:"groupId"`
	GroupTitle       string               `json:"groupTitle"`
	Kept             bool                 `json:"kept"`
	PrChip           string               `json:"prChip"`
	PR               *TaskPR              `json:"pr"`
	SessionPRs       []TaskPR             `json:"sessionPrs"`
	ExtraRepoCount   int                  `json:"extraRepoCount"`
	CreatedAt        string               `json:"createdAt"`
	UpdatedAt        string               `json:"updatedAt"`
	Todos            []Todo               `json:"todos"`
	RowTokens        []RowToken           `json:"rowTokens"`
	StartsAt         string               `json:"startsAt"`
}

type Todo struct {
	Done bool `json:"done"`
}

type RowToken struct {
	Text      string  `json:"text"`
	Tone      string  `json:"tone"`
	Source    string  `json:"source"`
	ExpiresAt float64 `json:"expiresAt"`
}

type _unusedFloat64 = float64

func (t Task) Name() string {
	if t.Label != "" {
		return t.Label
	}
	return t.Title
}

func (t Task) Row() bridge.TaskRow {
	var rs *bridge.RowStatus
	if t.RowStatus != nil {
		rs = &bridge.RowStatus{Kind: t.RowStatus.Kind, Reason: t.RowStatus.Reason, AutoResumes: t.RowStatus.AutoResumes, Since: t.RowStatus.Since}
	}
	var bs *bridge.BotSaid
	if t.BotSaid != nil {
		bs = &bridge.BotSaid{Text: t.BotSaid.Text, From: t.BotSaid.From, Fresh: t.BotSaid.Fresh, Quiet: t.BotSaid.Quiet}
	}
	var eng *bridge.Engine
	if t.Engine != nil {
		eng = &bridge.Engine{ID: t.Engine.ID, Name: t.Engine.Name, Protocol: t.Engine.Protocol}
	}
	row := bridge.TaskRow{
		WorktreeRemoved: t.WorktreeRemoved,
		ID:              t.ID, Title: t.Title, Label: t.Label, Branch: t.Branch, Repo: t.Repo, RepoID: t.RepoID, Workspace: t.Workspace,
		Kind: t.Kind, Status: t.Status, Group: t.Group, Rank: t.Rank, Order: t.Order,
		Pinned: t.Pinned, InboxBot: t.InboxBot, Routine: t.Routine, Archived: t.Archived,
		NoProject: t.NoProject, Activity: t.Activity, RowStatus: rs, Engine: eng,
		ParentTaskID: t.ParentTaskID, Connector: t.Connector, BotSaid: bs, Deleting: t.Deleting,
		CreatedAt: t.CreatedAt, UpdatedAt: t.UpdatedAt,
		Kept: t.Kept, NoWorktree: t.NoWorktree, BaseRef: t.BaseRef,
		PrChip: t.PrChip, PrChipStale: t.PrChipStale, HasPrompt: t.HasPrompt,
		WorkspaceOn: t.WorkspaceOn, OwnsBranch: t.OwnsBranch,
	}
	if t.Machine != nil {
		row.Machine = &bridge.TaskMachine{ID: t.Machine.ID, Label: t.Machine.Label, Stale: t.Machine.Stale}
	}
	if t.PR != nil {
		pr := t.PR.row()
		row.PR = &pr
	}
	if t.SessionPRs != nil {
		prs := make([]bridge.TaskPR, len(t.SessionPRs))
		for i, pr := range t.SessionPRs {
			prs[i] = pr.row()
		}
		row.SessionPRs = &prs
	}
	if c := t.Changes; c != nil {
		added, deleted, ahead, behind := c.Added, c.Deleted, c.Ahead, c.Behind
		row.Changes = &bridge.RowChanges{Added: &added, Deleted: &deleted, Ahead: &ahead, Behind: &behind, Head: c.Head, Unreadable: c.Unreadable}
	}
	return row
}

func (p TaskPR) row() bridge.TaskPR {
	number, additions, deletions := p.Number, p.Additions, p.Deletions
	return bridge.TaskPR{
		Number: &number, URL: p.URL, Title: p.Title, Additions: &additions, Deletions: &deletions,
		Lifecycle: p.Lifecycle, CheckState: p.CheckState, ReviewDecision: p.ReviewDecision,
		Mergeable: p.Mergeable, MergeState: p.MergeState, BaseRef: p.BaseRef, HeadSha: p.HeadSHA,
	}
}

type Interrupted struct {
	Reason     string  `json:"reason"`
	StartedAt  float64 `json:"startedAt"`
	StoppedAt  float64 `json:"stoppedAt"`
	ResumingAt float64 `json:"resumingAt"`
	Needs      *string `json:"needs"`
}

type Attention struct {
	Pane         string       `json:"pane"`
	EpisodeKey   string       `json:"episodeKey"`
	Later        bool         `json:"later"`
	TaskID       string       `json:"taskId"`
	TabID        string       `json:"tabId"`
	State        string       `json:"state"`
	Unread       bool         `json:"unread"`
	At           float64      `json:"at"`
	ResumeAt     float64      `json:"resumeAt"`
	Label        string       `json:"label"`
	DeliveryID   string       `json:"deliveryId"`
	AutomationID string       `json:"automationId"`
	GateID       string       `json:"gateId"`
	Interrupted  *Interrupted `json:"interrupted"`
}

type Option struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type GateAnswer struct {
	Option string          `json:"option"`
	Text   string          `json:"text"`
	Look   json.RawMessage `json:"look"`
}

type Gate struct {
	ID          string          `json:"id"`
	TaskID      string          `json:"taskId"`
	TabID       string          `json:"tabId"`
	Question    string          `json:"question"`
	Options     []Option        `json:"options"`
	Recommended string          `json:"recommended"`
	Context     string          `json:"context"`
	Group       string          `json:"group"`
	Held        bool            `json:"held"`
	Status      string          `json:"status"`
	Answer      *GateAnswer     `json:"answer"`
	Unsure      bool            `json:"unsure"`
	Sending     bool            `json:"sending"`
	Handoff     string          `json:"handoff"`
	Label       string          `json:"label"`
	CreatedAt   string          `json:"createdAt"`
	Look        json.RawMessage `json:"look"`
}

type Channel struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Icon      string `json:"icon"`
	CreatedAt string `json:"createdAt"`
}

type Tab struct {
	ID          string   `json:"id"`
	Kind        string   `json:"kind"`
	Title       string   `json:"title"`
	EngineName  string   `json:"engineName"`
	Alive       *bool    `json:"alive"`
	EngineAlive *bool    `json:"engineAlive"`
	ViewOf      string   `json:"viewOf"`
	Rewinds     []Rewind `json:"rewinds"`
}

// Rewind is one time a tab's conversation went back, which can be undone.
type Rewind struct {
	ID     string `json:"id"`
	At     int64  `json:"at"`
	Text   string `json:"text"`
	Undone bool   `json:"undone"`
}

type Payload struct {
	Rev           int         `json:"rev"`
	Tasks         []Task      `json:"tasks"`
	Attention     []Attention `json:"attention"`
	Gates         []Gate      `json:"gates"`
	Archived      []Task      `json:"archived"`
	ArchivedKey   string      `json:"archivedKey"`
	InboxChannels []Channel   `json:"inboxChannels"`
}

func AvailableAttention(p Payload, tabs map[string][]Tab) []Attention {
	live := make(map[string]bool, len(p.Tasks))
	for _, t := range p.Tasks {
		if !t.Deleting {
			live[t.ID] = true
		}
	}
	out := make([]Attention, 0, len(p.Attention))
	for _, row := range p.Attention {
		if row.GateID != "" || row.State == "decision_needed" || IsRoutineState(row.State) {
			out = append(out, row)
			continue
		}
		if row.TaskID == "" || !live[row.TaskID] {
			continue
		}
		if row.State == "report_missing" || row.TabID == "" {
			out = append(out, row)
			continue
		}
		if list, ok := tabs[row.TaskID]; ok {
			found := false
			for _, tb := range list {
				if tb.ID == row.TabID {
					found = true
					break
				}
			}
			if !found {
				continue
			}
		}
		out = append(out, row)
	}
	return out
}

func PendingCount(p Payload, tabs map[string][]Tab) int {
	n := 0
	for _, row := range AvailableAttention(p, tabs) {
		if !row.Later {
			n++
		}
	}
	return n
}

func TabStripVisible(mode string, tabCount int) bool {
	switch mode {
	case "always":
		return true
	case "multipleOnly":
		return tabCount > 1
	default:
		return false
	}
}
