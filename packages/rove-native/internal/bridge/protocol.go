package bridge

import "encoding/json"

const ProtocolVersion = 1

type request struct {
	ID   int64  `json:"id"`
	Op   string `json:"op"`
	Args any    `json:"args,omitempty"`
}

type envelope struct {
	ID     *int64          `json:"id"`
	OK     *bool           `json:"ok"`
	Result json.RawMessage `json:"result"`
	Error  *APIError       `json:"error"`
	Event  string          `json:"event"`
	Data   json.RawMessage `json:"data"`
}

type APIError struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	Sent    bool   `json:"sent"`
	Spent   bool   `json:"spent"`
}

func (e *APIError) Error() string {
	if e.Message == "" {
		return e.Code
	}
	return e.Code + ": " + e.Message
}

type Hello struct {
	Protocol    int    `json:"protocol"`
	RoveVersion string `json:"roveVersion"`
	Host        string `json:"host"`
	Name        string `json:"name"`
}

type Activity struct {
	State string  `json:"state"`
	ForMs float64 `json:"forMs"`
	Since float64 `json:"since"`
}

type BotSaid struct {
	Text  string `json:"text"`
	From  string `json:"from"`
	Fresh bool   `json:"fresh"`
	Quiet bool   `json:"quiet"`
}

type RowStatus struct {
	Kind        string  `json:"kind"`
	Reason      string  `json:"reason"`
	AutoResumes bool    `json:"autoResumes"`
	Since       float64 `json:"since"`
}

type Engine struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type TaskRow struct {
	ID           string     `json:"id"`
	Title        string     `json:"title"`
	Label        string     `json:"label"`
	Branch       string     `json:"branch"`
	Repo         string     `json:"repo"`
	RepoID       string     `json:"repoId"`
	Kind         string     `json:"kind"`
	Status       string     `json:"status"`
	Group        string     `json:"group"`
	Rank         float64    `json:"rank"`
	Order        *float64   `json:"order"`
	Pinned       bool       `json:"pinned"`
	InboxBot     bool       `json:"inboxBot"`
	Routine      bool       `json:"routine"`
	Archived     bool       `json:"archived"`
	NoProject    bool       `json:"noProject"`
	Activity     *Activity  `json:"activity"`
	RowStatus    *RowStatus `json:"rowStatus"`
	Engine       *Engine    `json:"engine"`
	ParentTaskID string     `json:"parentTaskId"`
	Connector    string     `json:"connector"`
	BotSaid      *BotSaid   `json:"botSaid"`
	Deleting     bool       `json:"deleting"`
	CreatedAt    string     `json:"createdAt"`
	UpdatedAt    string     `json:"updatedAt"`
}

func (t TaskRow) Name() string {
	if t.Label != "" {
		return t.Label
	}
	return t.Title
}

type TasksPayload struct {
	Rev   int       `json:"rev"`
	Tasks []TaskRow `json:"tasks"`
}

type TabRow struct {
	ID             string `json:"id"`
	Kind           string `json:"kind"`
	Title          string `json:"title"`
	EngineName     string `json:"engineName"`
	EngineProtocol string `json:"engineProtocol"`
	Alive          *bool  `json:"alive"`
	EngineAlive    *bool  `json:"engineAlive"`
}

type TabsReply struct {
	Tabs []TabRow `json:"tabs"`
}

type RawMessage struct {
	Role      string     `json:"role"`
	Timestamp string     `json:"timestamp"`
	Index     *int       `json:"index"`
	Blocks    []RawBlock `json:"blocks"`
}

type RawBlock struct {
	Type         string          `json:"type"`
	Text         string          `json:"text"`
	CallID       string          `json:"callId"`
	Name         string          `json:"name"`
	Input        json.RawMessage `json:"input"`
	Output       json.RawMessage `json:"output"`
	IsError      bool            `json:"isError"`
	Declined     bool            `json:"declined"`
	TokensBefore *int            `json:"tokensBefore"`
}

type History struct {
	SessionID     string       `json:"sessionId"`
	Messages      []RawMessage `json:"messages"`
	FirstIndex    int          `json:"firstIndex"`
	TotalMessages *int         `json:"totalMessages"`
}

type TerminalTail struct {
	Tail []string `json:"tail"`
}

type TranscriptRead struct {
	Source      string        `json:"source"`
	History     *History      `json:"history"`
	Terminal    *TerminalTail `json:"terminal"`
	Cursor      *string       `json:"cursor"`
	OlderCursor *string       `json:"olderCursor"`
	StartedOver bool          `json:"startedOver"`
}

type TranscriptUpdate struct {
	TaskID      string        `json:"taskId"`
	Tab         string        `json:"tab"`
	Reset       bool          `json:"reset"`
	Source      string        `json:"source"`
	History     *History      `json:"history"`
	Terminal    *TerminalTail `json:"terminal"`
	Cursor      *string       `json:"cursor"`
	OlderCursor *string       `json:"olderCursor"`
	StartedOver bool          `json:"startedOver"`
}

type SendReply struct {
	Delivered bool   `json:"delivered"`
	Queued    bool   `json:"queued"`
	Reason    string `json:"reason"`
}

type PrefsReply struct {
	Prefs  map[string]json.RawMessage `json:"prefs"`
	Themes []ThemeEntry               `json:"themes"`
}

func (p PrefsReply) String(name string) string {
	raw, ok := p.Prefs[name]
	if !ok {
		return ""
	}
	var s string
	if json.Unmarshal(raw, &s) != nil {
		return ""
	}
	return s
}

type ThemeEntry struct {
	Name    string            `json:"name"`
	Bundled bool              `json:"bundled"`
	Mode    string            `json:"mode"`
	Dark    map[string]string `json:"dark"`
	Light   map[string]string `json:"light"`
}
