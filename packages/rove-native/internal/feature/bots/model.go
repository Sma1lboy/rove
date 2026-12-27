package bots

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"maps"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/avatar"
	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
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

type Model struct {
	app     *state.App
	request func(ctx context.Context, op string, args any, out any) error
	post    func(func())

	Payload       *ui.Signal[Payload]
	Loaded        *ui.Signal[bool]
	LoadErr       *ui.Signal[string]
	Engines       *ui.Signal[EnginesInfo]
	LookRev       *ui.Signal[int]
	Tab           *ui.Signal[string]
	Query         *ui.Signal[string]
	Selected      *ui.Signal[string]
	NewForm       *ui.Signal[bool]
	RenameOpen    *ui.Signal[bool]
	RenameText    *ui.Signal[string]
	RenameErr     *ui.Signal[string]
	LookOpen      *ui.Signal[bool]
	FilesOpen     *ui.Signal[bool]
	FileEdit      *ui.Signal[string]
	FileErr       *ui.Signal[string]
	SessionsOpen  *ui.Signal[bool]
	DeleteOpen    *ui.Signal[bool]
	NewConvOpen   *ui.Signal[bool]
	NewConvText   *ui.Signal[string]
	NewConvEngine *ui.Signal[string]
	NewConvBring  *ui.Signal[bool]
	NewConvErr    *ui.Signal[string]
	Busy          *ui.Signal[map[string]bool]
	EditRev       *ui.Signal[int]

	NewName     *ui.Signal[string]
	NewPurpose  *ui.Signal[string]
	NewLook     *ui.Signal[avatar.Look]
	NewEngine   *ui.Signal[string]
	NewCheckins *ui.Signal[bool]
	NewAsks     *ui.Signal[bool]
	NewErr      *ui.Signal[string]
	NewLookOpen *ui.Signal[bool]

	GroupList          *ui.Signal[[]BotGroup]
	GroupsLoaded       *ui.Signal[bool]
	GroupsErr          *ui.Signal[string]
	GroupID            *ui.Signal[string]
	GroupFormOpen      *ui.Signal[bool]
	GroupEditID        *ui.Signal[string]
	GroupName          *ui.Signal[string]
	GroupPickRev       *ui.Signal[int]
	GroupErr           *ui.Signal[string]
	GroupDeleteConfirm *ui.Signal[string]
	Thread             *ui.Signal[GroupThread]
	History            *ui.Signal[[]GroupTurn]
	Turns              *ui.Signal[[]GroupTurn]
	ThreadRoot         *ui.Signal[string]
	ThreadTurns        *ui.Signal[[]GroupTurn]
	ThreadLoaded       *ui.Signal[bool]
	ThreadErr          *ui.Signal[string]
	ThreadList         *ui.Signal[[]GroupThreadItem]
	ThreadListLoaded   *ui.Signal[bool]
	GroupQuote         *ui.Signal[*GroupQuote]
	GroupFiles         *ui.Signal[[]GroupFile]
	GroupUploading     *ui.Signal[int]
	GroupMediaRev      *ui.Signal[int]
	GroupInfo          *ui.Signal[map[string]string]
	Board              *ui.Signal[GroupBoard]
	BoardErr           *ui.Signal[string]
	SideOpen           *ui.Signal[bool]
	SideTab            *ui.Signal[string]
	SearchQuery        *ui.Signal[string]
	SearchResult       *ui.Signal[GroupFound]
	SearchErr          *ui.Signal[string]
	Around             *ui.Signal[GroupAround]
	AroundErr          *ui.Signal[string]
	BoardAddKind       *ui.Signal[string]
	BoardAddText       *ui.Signal[string]
	BoardAddURL        *ui.Signal[string]
	HandoffSource      *ui.Signal[HandoffSource]
	HandoffKind        *ui.Signal[string]
	HandoffTarget      *ui.Signal[string]
	HandoffPreview     *ui.Signal[string]
	HandoffSeen        *ui.Signal[string]
	HandoffErr         *ui.Signal[string]
	HandoffDone        *ui.Signal[string]

	mu           sync.Mutex
	inFlight     map[string]bool
	onceFor      map[string]string
	onceSeq      uint64
	lastFP       string
	drafts       map[string]*ui.Signal[string]
	ctx          *ui.Context
	looks        map[string]avatar.Look
	images       map[string]map[string]ui.ImageSource
	media        map[string]ui.ImageSource
	mediaAsked   map[string]bool
	lookAsked    map[string]bool
	sessions     map[string][]PastSession
	sessionsTask string
	files        map[string]string
	fileBase     map[string]string
	fileConflict map[string]string
	engineAsked  bool
	newConvID    string
	groupPollGen int
	groupPollID  string
	groupPicks   map[string]bool
	noFetch      bool
	inline       bool
	selectedTab  string
}

type HandoffSource struct {
	From string
	Item string
	Text string
}

var (
	modelsMu sync.Mutex
	models   = map[*state.App]*Model{}
)

func modelFor(app *state.App) *Model {
	modelsMu.Lock()
	defer modelsMu.Unlock()
	m := models[app]
	if m == nil {
		m = newModel(app)
		models[app] = m
	}
	return m
}

func newModel(app *state.App) *Model {
	m := &Model{
		app:                app,
		post:               app.Post,
		Payload:            ui.NewSignalFunc(Payload{}, nil),
		Loaded:             ui.NewSignal(false),
		LoadErr:            ui.NewSignal(""),
		Engines:            ui.NewSignalFunc(EnginesInfo{}, nil),
		LookRev:            ui.NewSignal(0),
		Tab:                ui.NewSignal("visible"),
		Query:              ui.NewSignal(""),
		Selected:           ui.NewSignal(""),
		NewForm:            ui.NewSignal(false),
		RenameOpen:         ui.NewSignal(false),
		RenameText:         ui.NewSignal(""),
		RenameErr:          ui.NewSignal(""),
		LookOpen:           ui.NewSignal(false),
		FilesOpen:          ui.NewSignal(false),
		FileEdit:           ui.NewSignal(""),
		FileErr:            ui.NewSignal(""),
		SessionsOpen:       ui.NewSignal(false),
		DeleteOpen:         ui.NewSignal(false),
		NewConvOpen:        ui.NewSignal(false),
		NewConvText:        ui.NewSignal(""),
		NewConvEngine:      ui.NewSignal(""),
		NewConvBring:       ui.NewSignal(false),
		NewConvErr:         ui.NewSignal(""),
		Busy:               ui.NewSignalFunc(map[string]bool{}, maps.Equal),
		EditRev:            ui.NewSignal(0),
		NewName:            ui.NewSignal(""),
		NewPurpose:         ui.NewSignal(""),
		NewLook:            ui.NewSignalFunc(avatar.Look{Shape: "circle", Color: "#f08a24"}, nil),
		NewEngine:          ui.NewSignal(""),
		NewCheckins:        ui.NewSignal(true),
		NewAsks:            ui.NewSignal(false),
		NewErr:             ui.NewSignal(""),
		NewLookOpen:        ui.NewSignal(false),
		GroupList:          ui.NewSignalFunc([]BotGroup(nil), nil),
		GroupsLoaded:       ui.NewSignal(false),
		GroupsErr:          ui.NewSignal(""),
		GroupID:            ui.NewSignal(""),
		GroupFormOpen:      ui.NewSignal(false),
		GroupEditID:        ui.NewSignal(""),
		GroupName:          ui.NewSignal(""),
		GroupPickRev:       ui.NewSignal(0),
		GroupErr:           ui.NewSignal(""),
		GroupDeleteConfirm: ui.NewSignal(""),
		Thread:             ui.NewSignalFunc(GroupThread{}, nil),
		History:            ui.NewSignalFunc([]GroupTurn(nil), nil),
		Turns:              ui.NewSignalFunc([]GroupTurn(nil), nil),
		ThreadRoot:         ui.NewSignal(""),
		ThreadTurns:        ui.NewSignalFunc([]GroupTurn(nil), nil),
		ThreadLoaded:       ui.NewSignal(false),
		ThreadErr:          ui.NewSignal(""),
		ThreadList:         ui.NewSignalFunc([]GroupThreadItem(nil), nil),
		ThreadListLoaded:   ui.NewSignal(false),
		GroupQuote:         ui.NewSignal[*GroupQuote](nil),
		GroupFiles:         ui.NewSignalFunc([]GroupFile(nil), nil),
		GroupUploading:     ui.NewSignal(0),
		GroupMediaRev:      ui.NewSignal(0),
		GroupInfo:          ui.NewSignalFunc(map[string]string{}, maps.Equal),
		Board:              ui.NewSignalFunc(GroupBoard{}, nil),
		BoardErr:           ui.NewSignal(""),
		SideOpen:           ui.NewSignal(false),
		SideTab:            ui.NewSignal("members"),
		SearchQuery:        ui.NewSignal(""),
		SearchResult:       ui.NewSignalFunc(GroupFound{}, nil),
		SearchErr:          ui.NewSignal(""),
		Around:             ui.NewSignalFunc(GroupAround{}, nil),
		AroundErr:          ui.NewSignal(""),
		BoardAddKind:       ui.NewSignal("todo"),
		BoardAddText:       ui.NewSignal(""),
		BoardAddURL:        ui.NewSignal(""),
		HandoffSource:      ui.NewSignal(HandoffSource{}),
		HandoffKind:        ui.NewSignal("session"),
		HandoffTarget:      ui.NewSignal(""),
		HandoffPreview:     ui.NewSignal(""),
		HandoffSeen:        ui.NewSignal(""),
		HandoffErr:         ui.NewSignal(""),
		HandoffDone:        ui.NewSignal(""),
		inFlight:           map[string]bool{},
		onceFor:            map[string]string{},
		drafts:             map[string]*ui.Signal[string]{},
		looks:              map[string]avatar.Look{},
		images:             map[string]map[string]ui.ImageSource{},
		media:              map[string]ui.ImageSource{},
		mediaAsked:         map[string]bool{},
		lookAsked:          map[string]bool{},
		sessions:           map[string][]PastSession{},
		files:              map[string]string{},
		fileBase:           map[string]string{},
		fileConflict:       map[string]string{},
		groupPicks:         map[string]bool{},
	}
	app.Client.On("tasks", func(raw json.RawMessage) {
		var p Payload
		if json.Unmarshal(raw, &p) != nil {
			return
		}
		app.Post(func() { m.publish(p) })
	})
	app.Client.On("tasks.patch", func(json.RawMessage) {
		go m.refresh()
	})
	app.Client.OnOpen(func() { go m.refresh() })
	return m
}

func (m *Model) onceToken(key, text string) string {
	m.mu.Lock()
	defer m.mu.Unlock()
	k := key + "\x00" + text
	if v, ok := m.onceFor[k]; ok {
		return v
	}
	m.onceSeq++
	v := "bots-" + strconv.FormatUint(m.onceSeq, 10)
	m.onceFor[k] = v
	return v
}

func (m *Model) clearOnce(key, text string) {
	m.mu.Lock()
	delete(m.onceFor, key+"\x00"+text)
	m.mu.Unlock()
}

func (m *Model) do(ctx context.Context, op string, args any, out any) error {
	if m.request != nil {
		return m.request(ctx, op, args, out)
	}
	return m.app.Client.Request(ctx, op, args, out)
}

func (m *Model) toastNow(kind, msg string) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: "bots-" + kind, Type: kind, Title: msg})
}

func (m *Model) toast(kind, msg string) {
	m.post(func() { m.toastNow(kind, msg) })
}

func errorText(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		if api.Code == "NOT_CONNECTED" {
			return i18n.Peek("bots.notConnected")
		}
		if api.Message != "" {
			return api.Message
		}
		return api.Code
	}
	return err.Error()
}

func (m *Model) refresh() {
	if !m.app.IsOpen() {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var p Payload
	err := m.do(ctx, "tasks.subscribe", map[string]any{}, &p)
	if err != nil {
		m.post(func() {
			if m.Loaded.Peek() {
				return
			}
			m.LoadErr.Set(errorText(err))
		})
		return
	}
	m.post(func() {
		m.LoadErr.Set("")
		m.publish(p)
	})
}

func (m *Model) publish(p Payload) {
	raw, _ := json.Marshal(p)
	fp := string(raw)
	if fp == m.lastFP && m.Loaded.Peek() {
		return
	}
	m.lastFP = fp
	m.Payload.Set(p)
	m.LoadErr.Set("")
	m.Loaded.Set(true)
	if !m.noFetch {
		go m.fetchLooks(p)
		go m.ensureEngines()
	}
	bot := m.Selected.Peek()
	if bot != "" {
		found := false
		for _, t := range p.Tasks {
			if t.ID == bot && isBot(t) && !t.Archived {
				found = true
				break
			}
		}
		if !found {
			m.Selected.Set("")
		}
	}
}

func (m *Model) fetchLooks(p Payload) {
	var need []string
	m.mu.Lock()
	for _, t := range slices.Concat(p.Tasks, p.Archived) {
		if !isBot(t) {
			continue
		}
		if !m.lookAsked[t.ID] {
			m.lookAsked[t.ID] = true
			need = append(need, t.ID)
		}
	}
	m.mu.Unlock()
	for _, id := range need {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		var reply struct {
			Look   json.RawMessage   `json:"look"`
			Images map[string]string `json:"images"`
		}
		err := m.do(ctx, "bots.avatar", map[string]any{"taskId": id}, &reply)
		cancel()
		if err != nil {
			continue
		}
		var look avatar.Look
		hasLook := len(reply.Look) > 0 && string(reply.Look) != "null" && json.Unmarshal(reply.Look, &look) == nil
		imgs := map[string]ui.ImageSource{}
		for pose, raw := range reply.Images {
			if src, ok := decodeDataURL(raw); ok {
				imgs[pose] = src
			}
		}
		if !hasLook && len(imgs) == 0 {
			continue
		}
		m.mu.Lock()
		if hasLook {
			m.looks[id] = look
		}
		if len(imgs) > 0 {
			m.images[id] = imgs
		}
		m.mu.Unlock()
		m.post(func() { m.LookRev.Update(func(v int) int { return v + 1 }) })
	}
}

func (m *Model) Look(taskID string) avatar.Look {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.looks[taskID]
}

func (m *Model) ensureEngines() {
	m.mu.Lock()
	if m.engineAsked {
		m.mu.Unlock()
		return
	}
	m.engineAsked = true
	m.mu.Unlock()
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var info EnginesInfo
	if err := m.do(ctx, "bots.engines", map[string]any{}, &info); err != nil {
		m.mu.Lock()
		m.engineAsked = false
		m.mu.Unlock()
		return
	}
	m.post(func() { m.Engines.Set(info) })
}

func (m *Model) claim(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.inFlight[key] {
		return false
	}
	m.inFlight[key] = true
	return true
}

func (m *Model) release(key string) {
	m.mu.Lock()
	delete(m.inFlight, key)
	m.mu.Unlock()
}

func (m *Model) InFlight(key string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.inFlight[key]
}

func (m *Model) setBusy(key string, on bool) {
	m.post(func() {
		m.Busy.Update(func(old map[string]bool) map[string]bool {
			next := maps.Clone(old)
			if next == nil {
				next = map[string]bool{}
			}
			if on {
				next[key] = true
			} else {
				delete(next, key)
			}
			return next
		})
	})
}

func (m *Model) BusyNow(key string) bool { return m.BusyPeek(key) }

func (m *Model) BusyPeek(key string) bool {
	return m.Busy.Get()[key]
}

func (m *Model) draft(key string) *ui.Signal[string] {
	if s := m.drafts[key]; s != nil {
		return s
	}
	s := ui.NewSignal("")
	m.drafts[key] = s
	return s
}

func (m *Model) Draft(key string) string { return m.draft(key).Peek() }

func (m *Model) SetDraft(key, text string) { m.draft(key).Set(text) }

func isBot(t Task) bool          { return t.Connector == "bot" }
func isConversation(t Task) bool { return t.Connector == "bot-chat" }

func repoFolder(repo string) string {
	s := strings.TrimRight(repo, "/\\")
	if i := strings.LastIndexAny(s, "/\\"); i >= 0 {
		return s[i+1:]
	}
	return s
}

func botID(t Task) string { return repoFolder(t.Repo) }

func BotFamily(bot Task, tasks []Task) []Task {
	ids := map[string]bool{bot.ID: true}
	var out []Task
	for grew := true; grew; {
		grew = false
		for _, t := range tasks {
			if ids[t.ID] {
				continue
			}
			fromParent := t.ParentTaskID != "" && ids[t.ParentTaskID]
			fromDispatcher := t.DispatcherTaskID != "" && ids[t.DispatcherTaskID]
			if !fromParent && !fromDispatcher {
				continue
			}
			ids[t.ID] = true
			out = append(out, t)
			grew = true
		}
	}
	return out
}

func BotChats(bot Task, tasks []Task) []Task {
	var out []Task
	for _, t := range tasks {
		if isConversation(t) && t.ParentTaskID == bot.ID {
			out = append(out, t)
		}
	}
	return out
}

func openAsks(bot Task, tasks []Task, gates []Gate) []Gate {
	ids := map[string]bool{bot.ID: true}
	for _, t := range BotFamily(bot, tasks) {
		ids[t.ID] = true
	}
	var out []Gate
	for _, g := range gates {
		if g.Status == "open" && ids[g.TaskID] {
			out = append(out, g)
		}
	}
	return out
}

func botNeedsCount(bot Task, tasks []Task, gates []Gate) int {
	asks := openAsks(bot, tasks, gates)
	asked := map[string]bool{}
	for _, g := range asks {
		asked[g.TaskID] = true
	}
	stuck := 0
	for _, row := range BotFamily(bot, tasks) {
		if !isLiving(row) || isRunning(row) {
			continue
		}
		waiting := row.RowStatus != nil && row.RowStatus.Kind == "needs-input"
		if isError(row) || (waiting && !asked[row.ID]) {
			stuck++
		}
	}
	return len(asks) + stuck
}

func isLiving(row Task) bool {
	if row.Archived || row.Deleting {
		return false
	}
	return row.Status != "done" && row.Status != "canceled"
}

func isError(row Task) bool {
	return (row.RowStatus != nil && row.RowStatus.Kind == "attention") || row.Status == "error"
}

func isRunning(row Task) bool {
	if row.RowStatus == nil {
		return false
	}
	if row.RowStatus.Kind == "running" {
		return true
	}
	return row.RowStatus.Kind == "busy" && row.RowStatus.Reason != "deleting"
}

type Action string

const (
	ActionIdle    Action = "idle"
	ActionWorking Action = "working"
	ActionWaiting Action = "waiting"
	ActionDone    Action = "done"
)

func botAction(status *Status, asks int) Action {
	if asks > 0 || (status != nil && status.Kind == "needs-input") {
		return ActionWaiting
	}
	if status != nil && status.Kind == "running" {
		return ActionWorking
	}
	if status != nil && status.Kind == "unseen" {
		return ActionDone
	}
	return ActionIdle
}

func botMood(task Task, asks int) Action {
	action := botAction(task.RowStatus, asks)
	if action == ActionDone || (action == ActionWorking && task.BotSaid != nil && task.BotSaid.Quiet) {
		return ActionIdle
	}
	return action
}

func botTrouble(task Task) string {
	status := task.RowStatus
	if (status == nil || status.Kind != "attention") && task.Status != "error" {
		return ""
	}
	reason := ""
	if status != nil {
		reason = status.Reason
	}
	switch reason {
	case "rate_limited":
		if status != nil && status.AutoResumes {
			return i18n.Peek("bots.troubleUsageResumes")
		}
		return i18n.Peek("bots.troubleUsage")
	case "dead":
		return i18n.Peek("bots.troubleStopped")
	case "restored":
		return i18n.Peek("bots.troubleRestored")
	case "delete_failed":
		return i18n.Peek("bots.troubleDelete")
	default:
		return i18n.Peek("bots.troubleFailed")
	}
}

type BotLine struct {
	Kind    string
	Text    string
	Trouble string
	Unread  bool
}

func botLine(task Task, asks int) BotLine {
	mood := botMood(task, asks)
	trouble := botTrouble(task)
	unread := botAction(task.RowStatus, asks) == ActionDone && task.BotSaid != nil && task.BotSaid.Fresh
	if mood == ActionWaiting || mood == ActionWorking {
		return BotLine{Kind: string(mood), Text: i18n.Peek("bots." + string(mood)), Trouble: trouble, Unread: unread}
	}
	if task.BotSaid == nil || task.BotSaid.Text == "" {
		return BotLine{Kind: "none", Trouble: trouble, Unread: unread}
	}
	text := task.BotSaid.Text
	if task.BotSaid.From == "you" {
		text = fmt.Sprintf(i18n.Peek("bots.saidYou"), text)
	}
	return BotLine{Kind: "said", Text: text, Trouble: trouble, Unread: unread}
}

func botStateLabel(task Task, asks int) string {
	if task.RowStatus != nil && task.RowStatus.Kind == "busy" && task.RowStatus.Reason == "deleting" {
		return i18n.Peek("bots.deleting")
	}
	line := botLine(task, asks)
	if line.Kind == "waiting" || line.Kind == "working" {
		return line.Text
	}
	return line.Trouble
}

func botPose(task Task, asks int) avatar.Pose {
	action := botAction(task.RowStatus, asks)
	if action == ActionWaiting {
		return avatar.Waiting
	}
	if task.RowStatus != nil && task.RowStatus.Kind == "attention" {
		if task.RowStatus.Reason == "rate_limited" && task.RowStatus.AutoResumes {
			return avatar.Asleep
		}
		return avatar.Failed
	}
	if task.Status == "error" && action == ActionIdle {
		return avatar.Failed
	}
	if action == ActionWorking && task.BotSaid != nil && task.BotSaid.Quiet {
		return avatar.Idle
	}
	switch action {
	case ActionWorking:
		return avatar.Working
	case ActionDone:
		return avatar.Done
	default:
		return avatar.Idle
	}
}

func canGroup(task Task) bool {
	return isBot(task) && !task.Deleting && !task.Archived
}

type Directory struct {
	Visible []Task
	Hidden  []Task
	CountV  int
	CountH  int
	Empty   bool
	Term    string
}

func engineLabel(id string) string {
	switch strings.ToLower(id) {
	case "claude":
		return "Claude"
	case "codex":
		return "Codex"
	case "magpie":
		return "Magpie"
	case "opencode":
		return "OpenCode"
	case "":
		return ""
	}
	r := []rune(id)
	r[0] = []rune(strings.ToUpper(string(r[0])))[0]
	return string(r)
}

func botDetails(task Task) string {
	parts := []string{}
	if task.Engine != nil && task.Engine.Name != "" {
		parts = append(parts, task.Engine.Name)
	}
	if task.Model != "" {
		parts = append(parts, task.Model)
	}
	if repo := repoFolder(task.Repo); repo != "" {
		parts = append(parts, repo)
	}
	return strings.Join(parts, " · ")
}

func BotDirectory(p Payload, tab, query string) Directory {
	var visible, hidden []Task
	for _, t := range p.Tasks {
		if isBot(t) && !t.Archived {
			visible = append(visible, t)
		}
	}
	for _, t := range p.Archived {
		if isBot(t) {
			hidden = append(hidden, t)
		}
	}
	term := strings.ToLower(strings.TrimSpace(query))
	pick := func(list []Task) []Task {
		if term == "" {
			return list
		}
		out := make([]Task, 0, len(list))
		for _, t := range list {
			hay := strings.ToLower(t.Name() + " " + botDetails(t) + " " + t.Model)
			if strings.Contains(hay, term) {
				out = append(out, t)
			}
		}
		return out
	}
	rows := pick(visible)
	if tab == "hidden" {
		rows = pick(hidden)
	}
	return Directory{
		Visible: rows,
		Hidden:  hidden,
		CountV:  len(visible),
		CountH:  len(hidden),
		Empty:   len(visible) == 0 && len(hidden) == 0,
		Term:    term,
	}
}

func (m *Model) botByID(id string) (Task, bool) {
	p := m.Payload.Peek()
	for _, t := range p.Tasks {
		if t.ID == id && isBot(t) {
			return t, true
		}
	}
	return Task{}, false
}

func (m *Model) asksOf(bot Task) int {
	return botNeedsCount(bot, m.Payload.Peek().Tasks, m.Payload.Peek().Gates)
}
