package bots

type GroupMember struct {
	ID     string `json:"id"`
	TaskID string `json:"taskId"`
	Name   string `json:"name"`
	Handle string `json:"handle"`
}

type BotGroup struct {
	ID        string        `json:"id"`
	Name      string        `json:"name"`
	Members   []GroupMember `json:"members"`
	Seq       int           `json:"seq"`
	Updated   int64         `json:"updated"`
	Dissolved int64         `json:"dissolved"`
	Last      string        `json:"last"`
	LastBy    string        `json:"lastBy"`
	LastPlain bool          `json:"lastPlain"`
	Busy      bool          `json:"busy"`
	Writing   bool          `json:"writing"`
}

type GroupFile struct {
	Name  string `json:"name"`
	Path  string `json:"path"`
	Kind  string `json:"kind"`
	Bytes int    `json:"bytes"`
}

type GroupQuote struct {
	Ref     string       `json:"ref"`
	Member  *GroupMember `json:"member"`
	Excerpt string       `json:"excerpt"`
}

type AskOption struct {
	Key    string `json:"key"`
	Label  string `json:"label"`
	Detail string `json:"detail"`
}

type AskStep struct {
	Label   string `json:"label"`
	Current bool   `json:"current"`
	Done    bool   `json:"done"`
}

type HeadlessAsk struct {
	ID       string      `json:"id"`
	Title    string      `json:"title"`
	Body     []string    `json:"body"`
	Options  []AskOption `json:"options"`
	Steps    []AskStep   `json:"steps"`
	Question bool        `json:"question"`
}

type GroupOffer struct {
	Items  []OfferItem `json:"items"`
	Closed string      `json:"closed"`
	Full   bool        `json:"full"`
}

type OfferItem struct {
	Kind string `json:"kind"`
	Text string `json:"text"`
	URL  string `json:"url"`
}

type GroupReply struct {
	ID      int          `json:"id"`
	Member  GroupMember  `json:"member"`
	State   string       `json:"state"`
	Stage   string       `json:"stage"`
	Fault   string       `json:"fault"`
	Typing  bool         `json:"typing"`
	Partial string       `json:"partial"`
	Why     string       `json:"why"`
	At      float64      `json:"at"`
	Board   []string     `json:"board"`
	Offer   *GroupOffer  `json:"offer"`
	Text    string       `json:"text"`
	Round   int          `json:"round"`
	Ask     *HeadlessAsk `json:"ask"`
	Fit     float64      `json:"fit"`
}

type GroupTook struct {
	State  string       `json:"state"`
	Ref    string       `json:"ref"`
	Member *GroupMember `json:"member"`
	Board  []string     `json:"board"`
	Left   int          `json:"left"`
}

type GroupTurn struct {
	Seq     int          `json:"seq"`
	At      float64      `json:"at"`
	Text    string       `json:"text"`
	Files   []GroupFile  `json:"files"`
	Quote   *GroupQuote  `json:"quote"`
	Thread  string       `json:"thread"`
	Author  *GroupMember `json:"author"`
	Call    string       `json:"call"`
	Status  string       `json:"status"`
	Fault   string       `json:"fault"`
	Replies []GroupReply `json:"replies"`
	Open    bool         `json:"open"`
	Calls   int          `json:"calls"`
	Ended   string       `json:"ended"`
	Rounds  int          `json:"rounds"`
	Took    *GroupTook   `json:"took"`
}

type GroupQueued struct {
	ID     string      `json:"id"`
	Text   string      `json:"text"`
	Files  []GroupFile `json:"files"`
	Quote  *GroupQuote `json:"quote"`
	Thread string      `json:"thread"`
	State  string      `json:"state"`
}

type GroupRun struct {
	Member  GroupMember  `json:"member"`
	Working bool         `json:"working"`
	Typing  bool         `json:"typing"`
	Ask     *HeadlessAsk `json:"ask"`
	Trigger int          `json:"trigger"`
}

type GroupThread struct {
	Group BotGroup      `json:"group"`
	Turn  *GroupTurn    `json:"turn"`
	Queue []GroupQueued `json:"queue"`
	Runs  []GroupRun    `json:"runs"`
}

type BoardAuthor struct {
	Kind   string       `json:"kind"`
	Member *GroupMember `json:"member"`
}

type BoardDone struct {
	By BoardAuthor `json:"by"`
	At float64     `json:"at"`
}

type BoardItem struct {
	ID   string      `json:"id"`
	Kind string      `json:"kind"`
	Text string      `json:"text"`
	URL  string      `json:"url"`
	By   BoardAuthor `json:"by"`
	At   float64     `json:"at"`
	From string      `json:"from"`
	Done *BoardDone  `json:"done"`
}

type HandoffTarget struct {
	Kind  string `json:"kind"`
	Repo  string `json:"repo"`
	Issue int    `json:"issue"`
	Title string `json:"title"`
	Task  string `json:"task"`
	Name  string `json:"name"`
}

type HandoffRow struct {
	ID   string        `json:"id"`
	From string        `json:"from"`
	Item string        `json:"item"`
	To   HandoffTarget `json:"to"`
	At   float64       `json:"at"`
}

type GroupBoard struct {
	Next  int          `json:"next"`
	Items []BoardItem  `json:"items"`
	Sent  []HandoffRow `json:"sent"`
}

type GroupHit struct {
	Ref    string       `json:"ref"`
	Seq    int          `json:"seq"`
	At     float64      `json:"at"`
	Member *GroupMember `json:"member"`
	Thread string       `json:"thread"`
	Text   string       `json:"text"`
	Count  int          `json:"count"`
}

type GroupFound struct {
	Hits      []GroupHit `json:"hits"`
	Reached   int        `json:"reached"`
	ReachedAt float64    `json:"reachedAt"`
	Next      int        `json:"next"`
	Unread    int        `json:"unread"`
}

type GroupAround struct {
	Thread string      `json:"thread"`
	Turns  []GroupTurn `json:"turns"`
	Older  bool        `json:"older"`
	Newer  bool        `json:"newer"`
}

func groupBusy(turn *GroupTurn) bool {
	if turn == nil {
		return false
	}
	if turn.Open {
		return true
	}
	for _, r := range turn.Replies {
		if r.State == "pending" {
			return true
		}
	}
	return false
}

func threadBusy(th GroupThread) bool {
	if groupBusy(th.Turn) {
		return true
	}
	for _, q := range th.Queue {
		if q.State == "" {
			return true
		}
	}
	for _, r := range th.Runs {
		if r.Working {
			return true
		}
	}
	return false
}
