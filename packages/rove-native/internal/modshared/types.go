package mods

import (
	"regexp"
	"strings"
)

const (
	OpPluginsList         = "plugins.list"
	OpPluginsMarket       = "plugins.market"
	OpBuiltinsList        = "builtinMods.list"
	OpSetEnabled          = "plugin.setEnabled"
	OpInstall             = "plugin.install"
	OpRemove              = "plugin.remove"
	OpSetBuiltinInstalled = "builtinMod.setInstalled"
)

const (
	FlowRef = "sma1lboy/rove-mods/github-flow"
	FlowID  = "rove.github-flow"
)

var SpecRe = regexp.MustCompile(`^[A-Za-z0-9][\w.-]*/[\w.-]+(/[\w.-]+)*$`)

func ValidSpec(spec string) bool {
	return SpecRe.MatchString(spec)
}

type Declares struct {
	Actions int `json:"actions"`
	Events  int `json:"events"`
	Panes   int `json:"panes"`
	Engines int `json:"engines"`
	Pages   int `json:"pages"`
	Widgets int `json:"widgets"`
}

type LastRun struct {
	At      float64 `json:"at"`
	Label   string  `json:"label"`
	OK      bool    `json:"ok"`
	Running bool    `json:"running"`
}

type Row struct {
	ID              string    `json:"id"`
	Name            string    `json:"name"`
	Description     string    `json:"description"`
	Icon            string    `json:"icon"`
	Version         string    `json:"version"`
	Enabled         bool      `json:"enabled"`
	Linked          bool      `json:"linked"`
	PlatformOK      bool      `json:"platformOk"`
	HooksDeclared   bool      `json:"hooksDeclared"`
	UpdateAvailable bool      `json:"updateAvailable"`
	Source          string    `json:"source"`
	Declares        *Declares `json:"declares"`
	LastRun         *LastRun  `json:"lastRun"`
}

type PluginsReply struct {
	Plugins []Row `json:"plugins"`
}

type Builtin struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
}

type BuiltinsReply struct {
	Mods []Builtin `json:"mods"`
}

type MarketEntry struct {
	Ref        string `json:"ref"`
	Desc       string `json:"desc"`
	Stars      *int   `json:"stars"`
	FirstParty bool   `json:"firstParty"`
	Installed  bool   `json:"installed"`
}

type MarketReply struct {
	Offline bool          `json:"offline"`
	Entries []MarketEntry `json:"entries"`
}

type MenuItem struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Checked  bool   `json:"checked"`
	Disabled bool   `json:"disabled"`
}

type MenuOther struct {
	Key         string `json:"key"`
	Label       string `json:"label"`
	Placeholder string `json:"placeholder"`
}

type Node struct {
	Type        string     `json:"type"`
	Direction   string     `json:"direction"`
	Gap         int        `json:"gap"`
	Padding     int        `json:"padding"`
	Border      bool       `json:"border"`
	Grow        bool       `json:"grow"`
	Tint        bool       `json:"tint"`
	Children    []Node     `json:"children"`
	Text        string     `json:"text"`
	Tone        string     `json:"tone"`
	Bold        bool       `json:"bold"`
	Small       bool       `json:"small"`
	Chip        bool       `json:"chip"`
	Key         string     `json:"key"`
	Label       string     `json:"label"`
	Placeholder string     `json:"placeholder"`
	Value       string     `json:"value"`
	Items       []MenuItem `json:"items"`
	Other       *MenuOther `json:"other"`
}

type Pane struct {
	Plugin string `json:"plugin"`
	Name   string `json:"name"`
	ID     string `json:"id"`
	Title  string `json:"title"`
	Tree   Node   `json:"tree"`
}

type Prompt struct {
	PromptID    string `json:"promptId"`
	Title       string `json:"title"`
	Placeholder string `json:"placeholder"`
	Initial     string `json:"initial"`
	TimeoutMS   int64  `json:"timeoutMs"`
}

func DisplayName(row Row) string {
	if row.Name != "" {
		return row.Name
	}
	return row.ID
}

func MarketName(ref string) string {
	parts := strings.Split(ref, "/")
	for i := len(parts) - 1; i >= 0; i-- {
		if parts[i] != "" {
			return parts[i]
		}
	}
	return ref
}

func HasFlow(rows []Row) bool {
	for _, row := range rows {
		if row.ID == FlowID {
			return true
		}
	}
	return false
}
