package chat

import (
	"bytes"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
)

type Status int

const (
	StatusIdle Status = iota
	StatusLoading
	StatusReady
	StatusEmpty
	StatusError
	StatusTerminal
)

type UnsentState struct {
	Pending   bool
	Failed    bool
	Uncertain bool
	Reason    string
}

type Entry struct {
	Key       string
	Index     int
	Role      string
	Timestamp string
	DayLabel  *ui.Signal[string]
	Text      *ui.Signal[string]
	Done      *ui.Signal[bool]
	Tools     *ui.Signal[[]Tool]
	Thought   *ui.Signal[string]
	Unsent    *ui.Signal[UnsentState]
	Pending   bool
	Failed    bool
	Uncertain bool
	Reason    string

	Prompt        string
	AskID         string
	Queued        bool
	Attachments   []feature.Attachment
	Ref           string
	ForkRef       *ui.Signal[string]
	Marker        string
	TokensBefore  *int
	NoticeKind    string
	NoticeStatus  string
	NoticeSummary string
	NoticeDetails string
	NoticeOpen    *ui.Signal[bool]
	afterIndex    int
	// typed is how many runes of a live answer have been revealed.
	typed  int
	once   string
	at     int64
	hasAsk bool
	// delivered: tab.send accepted it; the transcript may not show it yet.
	delivered bool
	// waits: sent mid-turn, listed above the composer until the agent takes it.
	waits    bool
	sending  bool
	cleared  bool
	followUp string
}

func toolsEqual(a, b []Tool) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		x, y := a[i], b[i]
		if x.CallID != y.CallID || x.Name != y.Name || x.Summary != y.Summary ||
			x.Output != y.Output || x.Failed != y.Failed || x.Declined != y.Declined ||
			x.Running != y.Running || !bytes.Equal(x.Input, y.Input) {
			return false
		}
	}
	return true
}

func newEntry(key, role string) *Entry {
	return &Entry{
		Key:        key,
		Role:       role,
		DayLabel:   ui.NewSignal(""),
		Text:       ui.NewSignal(""),
		Done:       ui.NewSignal(true),
		Tools:      ui.NewSignalFunc([]Tool(nil), toolsEqual),
		Thought:    ui.NewSignal(""),
		Unsent:     ui.NewSignal(UnsentState{}),
		ForkRef:    ui.NewSignal(""),
		NoticeOpen: ui.NewSignal(false),
	}
}

func (e *Entry) copyMeta(r RawEntry) {
	e.Marker = r.Marker
	e.TokensBefore = r.TokensBefore
	e.NoticeKind = r.NoticeKind
	e.NoticeStatus = r.NoticeStatus
	e.NoticeSummary = r.NoticeSummary
	e.NoticeDetails = r.NoticeDetails
}
