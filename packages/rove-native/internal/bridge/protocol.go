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
	// Detail is the whole error object, for the ops that add fields to it.
	Detail json.RawMessage `json:"-"`
}

func (e *APIError) UnmarshalJSON(b []byte) error {
	type plain APIError
	if err := json.Unmarshal(b, (*plain)(e)); err != nil {
		return err
	}
	e.Detail = append(json.RawMessage(nil), b...)
	return nil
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
	Relay       string `json:"relay"`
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
	ID       string `json:"id"`
	Name     string `json:"name"`
	Protocol string `json:"protocol"`
}

type TaskPR struct {
	Number         *int   `json:"number"`
	URL            string `json:"url"`
	Title          string `json:"title"`
	Additions      *int   `json:"additions"`
	Deletions      *int   `json:"deletions"`
	Lifecycle      string `json:"lifecycle"`
	CheckState     string `json:"checkState"`
	ReviewDecision string `json:"reviewDecision"`
	Mergeable      string `json:"mergeable"`
	MergeState     string `json:"mergeState"`
	BaseRef        string `json:"baseRef"`
	HeadSha        string `json:"headSha"`
}

type RowChanges struct {
	Added      *int   `json:"added"`
	Deleted    *int   `json:"deleted"`
	Ahead      *int   `json:"ahead"`
	Behind     *int   `json:"behind"`
	Head       string `json:"head"`
	Unreadable bool   `json:"unreadable"`
	NoRepo     bool   `json:"noRepo"`
}

type TaskMachine struct {
	ID    string `json:"id"`
	Label string `json:"label"`
	Stale bool   `json:"stale"`
}

type TaskRow struct {
	ID              string       `json:"id"`
	PR              *TaskPR      `json:"pr"`
	SessionPRs      *[]TaskPR    `json:"sessionPrs"`
	Changes         *RowChanges  `json:"changes"`
	PrChip          string       `json:"prChip"`
	PrChipStale     bool         `json:"prChipStale"`
	BaseRef         string       `json:"baseRef"`
	NoWorktree      bool         `json:"noWorktree"`
	Title           string       `json:"title"`
	Label           string       `json:"label"`
	Branch          string       `json:"branch"`
	Repo            string       `json:"repo"`
	RepoID          string       `json:"repoId"`
	Kind            string       `json:"kind"`
	Status          string       `json:"status"`
	Group           string       `json:"group"`
	Kept            bool         `json:"kept"`
	Rank            float64      `json:"rank"`
	Order           *float64     `json:"order"`
	Pinned          bool         `json:"pinned"`
	InboxBot        bool         `json:"inboxBot"`
	Routine         bool         `json:"routine"`
	Archived        bool         `json:"archived"`
	WorktreeRemoved bool         `json:"worktreeRemoved"`
	Workspace       string       `json:"workspace"`
	NoProject       bool         `json:"noProject"`
	Activity        *Activity    `json:"activity"`
	RowStatus       *RowStatus   `json:"rowStatus"`
	Engine          *Engine      `json:"engine"`
	Machine         *TaskMachine `json:"machine"`
	WorkspaceOn     string       `json:"workspaceOn"`
	OwnsBranch      *bool        `json:"ownsBranch"`
	HasPrompt       bool         `json:"hasPrompt"`
	ParentTaskID    string       `json:"parentTaskId"`
	Connector       string       `json:"connector"`
	BotSaid         *BotSaid     `json:"botSaid"`
	Deleting        bool         `json:"deleting"`
	CreatedAt       string       `json:"createdAt"`
	UpdatedAt       string       `json:"updatedAt"`

	Todos          *[]TaskTodo `json:"todos"`
	ExtraRepoCount int         `json:"extraRepoCount"`
}

type TaskTodo struct {
	Done bool `json:"done"`
}

func (t TaskRow) Name() string {
	if t.Label != "" {
		return t.Label
	}
	return t.Title
}

type GateOption struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type GateAnswer struct {
	Option string `json:"option"`
	Text   string `json:"text"`
}

type GateRow struct {
	ID          string       `json:"id"`
	TaskID      string       `json:"taskId"`
	TabID       string       `json:"tabId"`
	Question    string       `json:"question"`
	Options     []GateOption `json:"options"`
	Recommended string       `json:"recommended"`
	Context     string       `json:"context"`
	Group       string       `json:"group"`
	Status      string       `json:"status"`
	Answer      *GateAnswer  `json:"answer"`
	Held        bool         `json:"held"`
	Unsure      bool         `json:"unsure"`
	CreatedAt   string       `json:"createdAt"`
	Label       string       `json:"label"`
	// Look is the face a new bot will get, on the question that creates it.
	Look json.RawMessage `json:"look"`
}

type TasksPayload struct {
	Rev   int       `json:"rev"`
	Tasks []TaskRow `json:"tasks"`
	Gates []GateRow `json:"gates"`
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
	Ref       string     `json:"ref"`
	Index     *int       `json:"index"`
	Blocks    []RawBlock `json:"blocks"`
}

type RawBlock struct {
	Type         string          `json:"type"`
	Text         string          `json:"text"`
	Path         string          `json:"path"`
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
	FollowUp  string `json:"followUp"`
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

	FontFamily string `json:"fontFamily"`
}

type LivePlan struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}

type LiveProgress struct {
	StartedAt int64     `json:"startedAt"`
	MovedAt   int64     `json:"movedAt"`
	Phase     string    `json:"phase"`
	Plan      *LivePlan `json:"plan"`
}

type LiveOption struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type LiveStep struct {
	Label   string `json:"label"`
	Current bool   `json:"current"`
	Done    bool   `json:"done"`
}

type LiveAsk struct {
	ID       string       `json:"id"`
	Title    string       `json:"title"`
	Body     []string     `json:"body"`
	Options  []LiveOption `json:"options"`
	Steps    []LiveStep   `json:"steps"`
	Question bool         `json:"question"`
}

type FollowUp struct {
	ID      string `json:"id"`
	Text    string `json:"text"`
	Sending bool   `json:"sending"`
}

type LiveState struct {
	Working    bool            `json:"working"`
	Progress   *LiveProgress   `json:"progress"`
	Compacting bool            `json:"compacting"`
	Mode       string          `json:"mode"`
	Text       string          `json:"text"`
	Settled    string          `json:"settled"`
	Tool       string          `json:"tool"`
	ToolID     string          `json:"toolId"`
	Output     string          `json:"output"`
	Typing     bool            `json:"typing"`
	Ask        *LiveAsk        `json:"ask"`
	FollowUps  []FollowUp      `json:"followUpsWaiting"`
	Error      string          `json:"error"`
	Failure    json.RawMessage `json:"failure"`
}

type LiveUpdate struct {
	TaskID string     `json:"taskId"`
	TabID  string     `json:"tabId"`
	Live   *LiveState `json:"live"`
	At     int64      `json:"at"`
}

type LiveSubscribeReply struct {
	Live *LiveState `json:"live"`
	At   int64      `json:"at"`
}

type ContextMeter struct {
	Percent     *float64 `json:"percent"`
	Used        int      `json:"used"`
	Window      *int     `json:"window"`
	Approximate bool     `json:"approximate"`
	Estimated   bool     `json:"estimated"`
}

type ContextUsageReply struct {
	Meter   *ContextMeter `json:"meter"`
	Probing bool          `json:"probing"`
}
