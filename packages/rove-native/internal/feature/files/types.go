package files

import "encoding/json"

type filesListReply struct {
	Files     []string `json:"files"`
	Truncated bool     `json:"truncated"`
	ReplyKey  string   `json:"replyKey"`
	Root      string   `json:"root"`
	Unchanged bool     `json:"unchanged"`
}

type fileTextFile struct {
	Text     string `json:"text"`
	Rev      string `json:"rev"`
	Encoding string `json:"encoding"`
	ReadOnly string `json:"readOnly"`
}

type fileTextReply struct {
	Path string          `json:"path"`
	File json.RawMessage `json:"file"`
}

type filePartReply struct {
	Path    string `json:"path"`
	Mime    string `json:"mime"`
	Size    int64  `json:"size"`
	Offset  int64  `json:"offset"`
	Version string `json:"version"`
	Base64  string `json:"base64"`
}

type findHit struct {
	Path    string `json:"path"`
	Recent  bool   `json:"recent"`
	Changed bool   `json:"changed"`
}

type findReply struct {
	Hits  []findHit `json:"hits"`
	Total int       `json:"total"`
	More  bool      `json:"more"`
}

type searchHit struct {
	Line   int      `json:"line"`
	Text   string   `json:"text"`
	Ranges [][2]int `json:"ranges"`
}

type searchFile struct {
	Path string      `json:"path"`
	Hits []searchHit `json:"hits"`
	More int         `json:"more"`
}

type searchEnd struct {
	Matches   int  `json:"matches"`
	Files     int  `json:"files"`
	Truncated bool `json:"truncated"`
	TimedOut  bool `json:"timedOut"`
	Stopped   bool `json:"stopped"`
	TooLarge  int  `json:"tooLarge"`
}

type diffFileChange struct {
	Status  string `json:"status"`
	Added   *int   `json:"added"`
	Deleted *int   `json:"deleted"`
}

type diffFileRow struct {
	Path      string          `json:"path"`
	Status    string          `json:"status"`
	Added     *int            `json:"added"`
	Deleted   *int            `json:"deleted"`
	Scope     string          `json:"scope"`
	Committed *diffFileChange `json:"committed"`
}

type diffFilesReply struct {
	Base  string        `json:"base"`
	Files []diffFileRow `json:"files"`
}

type diffNote struct {
	Kind    string `json:"kind"`
	From    string `json:"from"`
	To      string `json:"to"`
	Change  string `json:"change"`
	Added   int    `json:"added"`
	Deleted int    `json:"deleted"`
}

type turnInfo struct {
	N    int  `json:"n"`
	Live bool `json:"live"`
}

type previewReply struct {
	Kind      string    `json:"kind"`
	Text      string    `json:"text"`
	OrigPath  string    `json:"origPath"`
	Image     bool      `json:"image"`
	SizeBytes *int64    `json:"sizeBytes"`
	Note      *diffNote `json:"note"`
	Message   string    `json:"message"`
	Version   string    `json:"version"`
	Turn      *turnInfo `json:"turn"`
}

type diffCommit struct {
	SHA     string `json:"sha"`
	Subject string `json:"subject"`
	At      *int64 `json:"at"`
}

type diffTurn struct {
	N  int    `json:"n"`
	At string `json:"at"`
}

type diffRefsReply struct {
	Branches []string     `json:"branches"`
	Remotes  []string     `json:"remotes"`
	Tags     []string     `json:"tags"`
	Commits  []diffCommit `json:"commits"`
	Turns    []diffTurn   `json:"turns"`
}

type diffComment struct {
	ID        string `json:"id"`
	FilePath  string `json:"filePath"`
	StartLine int    `json:"startLine,omitempty"`
	Line      int    `json:"line"`
	Body      string `json:"body"`
	Code      string `json:"code,omitempty"`
	CreatedAt int64  `json:"createdAt"`
	SentAt    *int64 `json:"sentAt,omitempty"`
}

type reviewListReply struct {
	Notes  []diffComment `json:"notes"`
	Unsent int           `json:"unsent"`
}

type reviewNoteReply struct {
	Note diffComment `json:"note"`
}

type reviewRemoveReply struct {
	Removed bool `json:"removed"`
}

type reviewSendReply struct {
	Sent      int    `json:"sent"`
	Delivered bool   `json:"delivered"`
	Reason    string `json:"reason"`
}

type prCheck struct {
	Name        string  `json:"name"`
	State       string  `json:"state"`
	DurationMs  *int64  `json:"durationMs"`
	StartedAt   *int64  `json:"startedAt"`
	CompletedAt *int64  `json:"completedAt"`
	URL         string  `json:"url"`
	RunID       *string `json:"runId"`
}

type prChecksReply struct {
	Outcome    string    `json:"outcome"`
	Detail     string    `json:"detail"`
	Total      int       `json:"total"`
	Checks     []prCheck `json:"checks"`
	Mergeable  string    `json:"mergeable"`
	MergeState string    `json:"mergeState"`
	Review     string    `json:"review"`
	Draft      bool      `json:"draft"`
}

type prCheckLogReply struct {
	Outcome string `json:"outcome"`
	Tail    string `json:"tail"`
	Detail  string `json:"detail"`
}
