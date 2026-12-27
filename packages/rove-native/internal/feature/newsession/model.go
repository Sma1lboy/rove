package newsession

import (
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
)

const repoCap = 8

const shellEngine = ":shell"

type modelOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type rawEnginePath = icons.RawEnginePath

type rawEngineIcon = icons.RawEngineIcon

type engineRow struct {
	ID           string         `json:"id"`
	Name         string         `json:"name"`
	Protocol     string         `json:"protocol"`
	Enabled      *bool          `json:"enabled"`
	Installed    *bool          `json:"installed"`
	Ready        *bool          `json:"ready"`
	AcceptsModel *bool          `json:"acceptsModel"`
	Models       []modelOption  `json:"models"`
	EffortLevels []string       `json:"effortLevels"`
	Icon         *rawEngineIcon `json:"icon"`
	SVG          *ui.SVG        `json:"-"`
	Img          ui.ImageSource `json:"-"`
}

type remoteEngine struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Installed *bool  `json:"installed"`
}

type adoptableWorktree struct {
	Path        string `json:"path"`
	Branch      string `json:"branch"`
	Dirty       *bool  `json:"dirty"`
	RoveManaged bool   `json:"roveManaged"`
}

type probeResult struct {
	OK        bool                `json:"ok"`
	Repo      string              `json:"repo"`
	Reason    string              `json:"reason"`
	Git       *bool               `json:"git"`
	Denied    bool                `json:"denied"`
	Branches  []string            `json:"branches"`
	Current   *string             `json:"current"`
	Worktrees []adoptableWorktree `json:"worktrees"`
}

type machineRow struct {
	Alias     string `json:"alias"`
	HostLabel string `json:"hostLabel"`
	State     string `json:"state"`
	Version   string `json:"version"`
	Behind    bool   `json:"behind"`
	Sandbox   bool   `json:"sandbox"`
}

type remoteRepo struct {
	ID        string   `json:"id"`
	Primary   *string  `json:"primary"`
	Checkouts []string `json:"checkouts"`
}

type remotePickState struct {
	Set   bool
	Ref   string
	Clone bool
}

type remoteRepoList struct {
	Repos   []remoteRepo
	Loaded  bool
	Reason  string
	Message string
	Failed  string
}

type githubRepo struct {
	NameWithOwner string `json:"nameWithOwner"`
	Description   string `json:"description"`
	IsPrivate     bool   `json:"isPrivate"`
}

type githubRepos struct {
	Repos  []githubRepo
	Loaded bool
}

type fsListing struct {
	Base  string   `json:"base"`
	Home  string   `json:"home"`
	Names []string `json:"names"`
	Git   []string `json:"git"`
	Dir   *string  `json:"dir"`
}

type spawnReply struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	Machine        string   `json:"machine"`
	PendingStartID string   `json:"pendingStartId"`
}

type openTaskReply struct {
	TaskID         string `json:"taskId"`
	PendingStartID string `json:"pendingStartId"`
}

type enginePins struct {
	Model  string `json:"model,omitempty"`
	Effort string `json:"effort,omitempty"`
}

type engineSet struct {
	Engine string
	Model  string
	Effort string
}

type startRepo struct {
	Repo    string
	BaseRef string
}

type startInput struct {
	Repos       []startRepo
	Branch      string
	Engine      string
	CommandFrom string
	Engines     []string
	Prompt      string
	At          *time.Time
	Pins        enginePins
	PinsOf      map[string]enginePins
	Clones      []string
}

type attachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"`
}

type pendingAttachment struct {
	Key    string
	Name   string
	Thumb  ui.ImageSource
	Failed string
}
