package bots

import (
	"context"
	"encoding/json"
	"fmt"
	"maps"
	"reflect"
	"sort"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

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

type HeadlessAsk struct {
	ID       string      `json:"id"`
	Title    string      `json:"title"`
	Body     []string    `json:"body"`
	Options  []AskOption `json:"options"`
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

func (m *Model) refreshGroups() {
	if !m.app.IsOpen() {
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Groups []BotGroup `json:"groups"`
		}
		err := m.do(ctx, "bots.groups", map[string]any{}, &reply)
		m.post(func() {
			if err != nil {
				m.GroupsErr.Set(kit.ErrorText(err))
				if !m.GroupsLoaded.Peek() {
					m.GroupsLoaded.Set(true)
				}
				return
			}
			m.GroupsErr.Set("")
			m.GroupsLoaded.Set(true)
			m.GroupList.Set(reply.Groups)
		})
	}()
}

func (m *Model) findGroup(id string) (BotGroup, bool) {
	for _, g := range m.GroupList.Peek() {
		if g.ID == id {
			return g, true
		}
	}
	return BotGroup{}, false
}

func (m *Model) OpenGroup(id string) {
	m.GroupID.Set(id)
	m.SideOpen.Set(false)
	m.SideTab.Set("members")
	m.History.Set(nil)
	m.Thread.Set(GroupThread{})
	m.Turns.Set(nil)
	m.ThreadRoot.Set("")
	m.ThreadTurns.Set(nil)
	m.ThreadLoaded.Set(false)
	m.ThreadErr.Set("")
	m.ThreadList.Set(nil)
	m.ThreadListLoaded.Set(false)
	m.GroupQuote.Set(nil)
	m.GroupFiles.Set(nil)
	m.GroupUploading.Set(0)
	m.syncTurns()
	m.loadThreads(id)
	m.Board.Set(GroupBoard{})
	m.Around.Set(GroupAround{})
	m.SearchResult.Set(GroupFound{})
	m.SearchErr.Set("")
	m.SearchQuery.Set("")
	m.BoardErr.Set("")
	m.setHandoffSource(HandoffSource{})
	m.loadGroup(id, true)
	m.StartGroupPoll(id)
}

func setThreadIfChanged(m *Model, th GroupThread) {
	if reflect.DeepEqual(m.Thread.Peek(), th) {
		return
	}
	m.Thread.Set(th)
	m.syncTurns()
}

func (m *Model) CloseGroup() {
	m.mu.Lock()
	m.groupPollGen++
	m.groupPollID = ""
	m.mu.Unlock()
	m.GroupID.Set("")
	m.ThreadRoot.Set("")
	m.GroupQuote.Set(nil)
	m.GroupFiles.Set(nil)
	m.GroupUploading.Set(0)
}

func (m *Model) loadGroup(id string, withHistory bool) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var th GroupThread
		err := m.do(ctx, "bots.groupRead", map[string]any{"id": id}, &th)
		if err != nil {
			m.post(func() {
				if m.GroupID.Peek() == id {
					m.GroupsErr.Set(kit.ErrorText(err))
				}
			})
			return
		}
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			m.GroupsErr.Set("")
			setThreadIfChanged(m, th)
		})
		if withHistory && th.Group.Seq > 1 {
			before := th.Group.Seq
			if th.Turn != nil {
				before = th.Turn.Seq
			}
			if before > 1 {
				m.loadHistory(id, before)
			}
		}
		m.loadGroupInfo(id)
		m.loadBoard(id)
	}()
}

func (m *Model) loadHistory(id string, before int) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Turns []GroupTurn `json:"turns"`
		}
		if err := m.do(ctx, "bots.groupHistory", map[string]any{"id": id, "before": before}, &reply); err != nil {
			return
		}
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			m.History.Set(reply.Turns)
			m.syncTurns()
		})
	}()
}

func (m *Model) loadGroupInfo(id string) {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var reply struct {
		Members []struct {
			TaskID string `json:"taskId"`
			Role   string `json:"role"`
		} `json:"members"`
	}
	if err := m.do(ctx, "bots.groupInfo", map[string]any{"id": id}, &reply); err != nil {
		return
	}
	roles := map[string]string{}
	for _, row := range reply.Members {
		roles[row.TaskID] = row.Role
	}
	m.post(func() {
		if m.GroupID.Peek() == id {
			m.GroupInfo.Set(roles)
		}
	})
}

func (m *Model) StartGroupPoll(id string) {
	m.mu.Lock()
	m.groupPollGen++
	gen := m.groupPollGen
	m.groupPollID = id
	m.mu.Unlock()
	go m.pollGroup(id, gen, 0)
}

func (m *Model) pollGroup(id string, gen int, delay time.Duration) {
	if delay > 0 {
		time.Sleep(delay)
	}
	m.mu.Lock()
	current := m.groupPollGen == gen
	m.mu.Unlock()
	if !current || m.GroupID.Peek() != id || m.app.Page.Peek() != "bots" {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	var th GroupThread
	err := m.do(ctx, "bots.groupRead", map[string]any{"id": id}, &th)
	cancel()
	if err != nil {
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			go m.pollGroup(id, gen, 3000*time.Millisecond)
		})
		return
	}
	busy := threadBusy(th)
	m.post(func() {
		m.mu.Lock()
		current := m.groupPollGen == gen
		m.mu.Unlock()
		if !current || m.GroupID.Peek() != id {
			return
		}
		old := m.Thread.Peek()
		setThreadIfChanged(m, th)
		if root := m.ThreadRoot.Peek(); root != "" {
			m.loadThread(id, root)
		}
		if old.Turn != nil && th.Turn != nil && old.Turn.Seq != th.Turn.Seq && th.Turn.Seq > 0 {
			m.loadBoard(id)
		}
		if old.Group.Updated != th.Group.Updated && th.Group.Updated > 0 {
			m.refreshGroups()
		}
		d := 2800 * time.Millisecond
		if busy {
			d = 900 * time.Millisecond
		}
		go m.pollGroup(id, gen, d)
	})
}

func (m *Model) loadBoard(id string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		var b GroupBoard
		err := m.do(ctx, "bots.boardRead", map[string]any{"id": id}, &b)
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			if err != nil {
				m.BoardErr.Set(kit.ErrorText(err))
				return
			}
			m.Board.Set(b)
		})
	}()
}

func groupDraftKey(id string, thread ...string) string {
	if len(thread) > 0 && thread[0] != "" {
		return "group/" + id + "#" + thread[0]
	}
	return "group/" + id
}

func (m *Model) SendGroup(id, text string, updated int64, replyTo string) {
	m.sendGroup(id, text, updated, replyTo, "", nil)
}

func (m *Model) sendGroup(id, text string, updated int64, replyTo, thread string, files []GroupFile) {
	text = strings.TrimSpace(text)
	if text == "" || id == "" {
		return
	}
	key := "group-send:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	draftKey := groupDraftKey(id)
	once := m.onceToken(draftKey, text)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		args := map[string]any{"id": id, "updated": updated, "text": text, "queue": true, "once": once}
		if replyTo != "" {
			args["replyTo"] = replyTo
		}
		if thread != "" {
			args["thread"] = thread
		}
		if len(files) > 0 {
			list := make([]map[string]any, 0, len(files))
			for _, f := range files {
				list = append(list, map[string]any{"path": f.Path, "name": f.Name})
			}
			args["files"] = list
		}
		var out json.RawMessage
		err := m.do(ctx, "bots.groupSend", args, &out)
		m.post(func() {
			if err != nil {
				m.GroupErr.Set(groupSendError(err))
				m.setBusy(key, false)
				m.release(key)
				return
			}
			m.GroupErr.Set("")
			m.clearOnce(draftKey, text)
			sig := m.draft(draftKey)
			if strings.TrimSpace(sig.Peek()) == text {
				sig.Set("")
			}
			if m.GroupID.Peek() == id {
				m.GroupQuote.Set(nil)
				m.GroupFiles.Set(nil)
			}
			m.loadGroup(id, false)
			if thread != "" {
				m.loadThread(id, thread)
			}
			m.loadThreads(id)
			m.setBusy(key, false)
			m.release(key)
		})
	}()
}

func groupSendError(err error) string {
	msg := kit.ErrorText(err)
	low := strings.ToLower(msg)
	switch {
	case strings.Contains(low, "group changed") || strings.Contains(low, "busy"):
		return i18n.Peek("bots.groupGone")
	case strings.Contains(low, "queue full"):
		return i18n.Peek("bots.queueFull")
	case strings.Contains(low, "not found"):
		return i18n.Peek("bots.quoteMissing")
	default:
		return i18n.Peek("bots.groupSendError") + " " + msg
	}
}

func (m *Model) StopGroup(id string, seq int) {
	key := "group-stop:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.groupStop", map[string]any{"id": id, "seq": seq}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
			}
			m.loadGroup(id, false)
		})
	}()
}

func (m *Model) CancelQueued(id, queued string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.groupCancel", map[string]any{"id": id, "queued": queued}, nil)
		m.post(func() {
			if err != nil {
				msg := newSendError(err)
				kit.Toast(m.ctx, "error", msg)
			}
			m.loadGroup(id, false)
		})
	}()
}

func newSendError(err error) string {
	if err != nil && strings.Contains(strings.ToLower(err.Error()), "already sent") {
		return i18n.Peek("bots.queueGone")
	}
	return i18n.Peek("bots.queueCancelFailed")
}

func (m *Model) AnswerGroupAsk(id string, seq int, member, askID, key string) {
	lock := "group-answer:" + id + ":" + askID
	if !m.claim(lock) {
		return
	}
	m.setBusy(lock, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.groupAnswer", map[string]any{"id": id, "seq": seq, "member": member, "askId": askID, "key": key}, nil)
		m.post(func() {
			m.release(lock)
			m.setBusy(lock, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.loadGroup(id, false)
		})
	}()
}

func (m *Model) OfferTake(id, ref string) {
	key := "offer:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.offerTake", map[string]any{"id": id, "ref": ref}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.loadBoard(id)
			m.loadGroup(id, false)
		})
	}()
}

func (m *Model) OfferDecline(id, ref string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.offerDecline", map[string]any{"id": id, "ref": ref}, nil)
		m.post(func() {
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
			}
			m.loadGroup(id, false)
		})
	}()
}

func (m *Model) OpenGroupForm(editID string) {
	m.GroupEditID.Set(editID)
	m.GroupErr.Set("")
	m.GroupName.Set("")
	m.mu.Lock()
	m.groupPicks = map[string]bool{}
	m.mu.Unlock()
	if editID != "" {
		if g, ok := m.findGroup(editID); ok {
			m.GroupName.Set(g.Name)
			m.mu.Lock()
			for _, mem := range g.Members {
				m.groupPicks[mem.TaskID] = true
			}
			m.mu.Unlock()
		}
	}
	m.GroupFormOpen.Set(true)
	m.GroupPickRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) CloseGroupForm() {
	m.GroupFormOpen.Set(false)
	m.GroupEditID.Set("")
	m.GroupErr.Set("")
}

func (m *Model) IsGroupPicked(taskID string) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return m.groupPicks[taskID]
}

func (m *Model) PickCount() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.groupPicks)
}

func (m *Model) ToggleGroupPick(taskID string) {
	m.mu.Lock()
	if m.groupPicks[taskID] {
		delete(m.groupPicks, taskID)
	} else if len(m.groupPicks) < 6 {
		m.groupPicks[taskID] = true
	}
	m.mu.Unlock()
	m.GroupPickRev.Update(func(v int) int { return v + 1 })
}

func (m *Model) SaveGroupSync(ctx context.Context) (BotGroup, error) {
	p := m.Payload.Peek()
	name := strings.TrimSpace(m.GroupName.Peek())
	var chosen []Task
	names := []string{}
	m.mu.Lock()
	for id := range m.groupPicks {
		for _, t := range p.Tasks {
			if t.ID == id && canGroup(t) {
				chosen = append(chosen, t)
				names = append(names, t.Name())
				break
			}
		}
	}
	m.mu.Unlock()
	if name == "" {
		name = strings.Join(names, " · ")
		if len([]rune(name)) > 100 {
			name = string([]rune(name)[:100])
		}
	}
	if name == "" {
		return BotGroup{}, fmt.Errorf("%s", i18n.Peek("bots.groupName"))
	}
	if len(chosen) < 2 {
		return BotGroup{}, fmt.Errorf("%s", i18n.Peek("bots.pickMembers"))
	}
	if len(chosen) > 6 {
		return BotGroup{}, fmt.Errorf("%s", i18n.Peek("bots.groupLimit"))
	}
	members := make([]map[string]any, 0, len(chosen))
	for _, t := range chosen {
		members = append(members, map[string]any{"id": botID(t), "taskId": t.ID})
	}
	args := map[string]any{"name": name, "members": members}
	editID := m.GroupEditID.Peek()
	if editID != "" {
		if g, ok := m.findGroup(editID); ok {
			args["id"] = g.ID
			args["updated"] = g.Updated
		}
	}
	var group BotGroup
	if err := m.do(ctx, "bots.groupSave", args, &group); err != nil {
		return BotGroup{}, err
	}
	return group, nil
}

func (m *Model) SaveGroup() {
	key := "group-save"
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		group, err := m.SaveGroupSync(ctx)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.GroupErr.Set(kit.ErrorText(err))
				return
			}
			m.CloseGroupForm()
			m.refreshGroups()
			m.OpenGroup(group.ID)
		})
	}()
}

func (m *Model) DeleteGroup(g BotGroup) {
	key := "group-delete:" + g.ID
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.groupDelete", map[string]any{"id": g.ID, "updated": g.Updated}, nil)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			if m.GroupID.Peek() == g.ID {
				m.CloseGroup()
			}
			m.refreshGroups()
		})
	}()
}

func (m *Model) BoardAdd(id string) {
	kind := m.BoardAddKind.Peek()
	text := strings.TrimSpace(m.BoardAddText.Peek())
	url := strings.TrimSpace(m.BoardAddURL.Peek())
	if text == "" {
		return
	}
	if kind == "link" && !strings.HasPrefix(url, "https://") {
		m.BoardErr.Set(i18n.Peek("bots.boardBadLink"))
		return
	}
	key := "board-add:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		args := map[string]any{"id": id, "kind": kind, "text": text}
		if kind == "link" {
			args["url"] = url
		}
		var reply struct {
			Same bool `json:"same"`
		}
		err := m.do(ctx, "bots.boardAdd", args, &reply)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.BoardErr.Set(i18n.Peek("bots.boardError"))
				return
			}
			m.BoardErr.Set("")
			if reply.Same {
				kit.Toast(m.ctx, "info", i18n.Peek("bots.boardSame"))
			}
			m.BoardAddText.Set("")
			m.BoardAddURL.Set("")
			m.loadBoard(id)
		})
	}()
}

func (m *Model) BoardDone(id, item string, done bool) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.boardDone", map[string]any{"id": id, "item": item, "done": done}, nil)
		m.post(func() {
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.loadBoard(id)
		})
	}()
}

func (m *Model) BoardRemove(id, item string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := m.do(ctx, "bots.boardRemove", map[string]any{"id": id, "item": item}, nil)
		m.post(func() {
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			m.loadBoard(id)
		})
	}()
}

func (m *Model) SearchGroup(id string) {
	q := strings.TrimSpace(m.SearchQuery.Peek())
	if q == "" {
		m.SearchResult.Set(GroupFound{})
		m.SearchErr.Set("")
		return
	}
	key := "search:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var found GroupFound
		err := m.do(ctx, "bots.groupSearch", map[string]any{"id": id, "q": q}, &found)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.SearchErr.Set(kit.ErrorText(err))
				return
			}
			m.SearchErr.Set("")
			m.SearchResult.Set(found)
			m.Around.Set(GroupAround{})
		})
	}()
}

func (m *Model) GroupAround(id, ref string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var around GroupAround
		err := m.do(ctx, "bots.groupAround", map[string]any{"id": id, "ref": ref}, &around)
		m.post(func() {
			if err != nil {
				m.AroundErr.Set(kit.ErrorText(err))
				return
			}
			m.AroundErr.Set("")
			m.Around.Set(around)
		})
	}()
}

func (m *Model) setHandoffSource(s HandoffSource) {
	m.HandoffSource.Set(s)
	m.HandoffPreview.Set("")
	m.HandoffSeen.Set("")
	m.HandoffErr.Set("")
	m.HandoffDone.Set("")
}

func (m *Model) OpenHandoff(s HandoffSource) {
	m.setHandoffSource(s)
	m.HandoffKind.Set("session")
	target := ""
	for _, t := range m.Payload.Peek().Tasks {
		if t.ID != m.GroupID.Peek() && !t.Archived && !t.Deleting {
			target = t.ID
			break
		}
	}
	m.HandoffTarget.Set(target)
	m.SideOpen.Set(true)
	m.SideTab.Set("handoff")
}

func (m *Model) handoffArgs(id string, dry bool) (map[string]any, error) {
	src := m.HandoffSource.Peek()
	if src.From == "" && src.Item == "" {
		return nil, fmt.Errorf("%s", i18n.Peek("bots.handoffNoSource"))
	}
	kind := m.HandoffKind.Peek()
	target := strings.TrimSpace(m.HandoffTarget.Peek())
	if target == "" {
		return nil, fmt.Errorf("%s", i18n.Peek("bots.handoffNoTarget"))
	}
	args := map[string]any{"id": id, "to": kind}
	if src.Item != "" {
		args["item"] = src.Item
	} else {
		args["from"] = src.From
	}
	if kind == "issue" {
		args["repo"] = target
	} else {
		args["task"] = target
	}
	if dry {
		args["dry"] = true
	}
	return args, nil
}

func (m *Model) HandoffDry(id string) {
	args, err := m.handoffArgs(id, true)
	if err != nil {
		m.HandoffErr.Set(err.Error())
		return
	}
	key := "handoff:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Text string `json:"text"`
		}
		err := m.do(ctx, "bots.handOff", args, &reply)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.HandoffErr.Set(kit.ErrorText(err))
				return
			}
			m.HandoffErr.Set("")
			m.HandoffPreview.Set(reply.Text)
			m.HandoffSeen.Set(reply.Text)
		})
	}()
}

func (m *Model) HandoffSend(id string) {
	seen := m.HandoffSeen.Peek()
	if seen == "" {
		return
	}
	args, err := m.handoffArgs(id, false)
	if err != nil {
		m.HandoffErr.Set(err.Error())
		return
	}
	args["seen"] = seen
	key := "handoff:" + id
	if !m.claim(key) {
		return
	}
	m.setBusy(key, true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Handoff HandoffRow `json:"handoff"`
		}
		err := m.do(ctx, "bots.handOff", args, &reply)
		m.post(func() {
			m.release(key)
			m.setBusy(key, false)
			if err != nil {
				m.HandoffErr.Set(kit.ErrorText(err))
				return
			}
			m.HandoffErr.Set("")
			m.HandoffPreview.Set("")
			m.HandoffSeen.Set("")
			label := i18n.Peek("bots.handoffDone")
			if reply.Handoff.To.Kind == "issue" {
				label = fmt.Sprintf("#%d %s", reply.Handoff.To.Issue, reply.Handoff.To.Title)
			} else if reply.Handoff.To.Name != "" {
				label = reply.Handoff.To.Name
			}
			m.HandoffDone.Set(label)
			m.loadBoard(id)
		})
	}()
}

func memberByHandle(group BotGroup, handle string) (GroupMember, bool) {
	for _, m := range group.Members {
		if strings.EqualFold(m.Handle, handle) {
			return m, true
		}
	}
	return GroupMember{}, false
}

func mentionToken(text string) (query string, at int) {
	at = strings.LastIndex(text, "@")
	if at < 0 {
		return "", -1
	}
	if at > 0 {
		prev := text[at-1]
		if prev != ' ' && prev != '\t' && prev != '\n' {
			return "", -1
		}
	}
	tail := text[at+1:]
	if strings.ContainsAny(tail, " \t\n") {
		return "", -1
	}
	return tail, at
}

func mentionChoices(group BotGroup, query string) []GroupMember {
	q := strings.ToLower(strings.TrimSpace(query))
	out := make([]GroupMember, 0, len(group.Members))
	for _, m := range group.Members {
		if q == "" || strings.Contains(strings.ToLower(m.Handle), q) || strings.Contains(strings.ToLower(m.Name), q) {
			out = append(out, m)
		}
	}
	sort.SliceStable(out, func(i, j int) bool { return out[i].Handle < out[j].Handle })
	return out
}

func turnMessages(turn GroupTurn) []GroupReply {
	out := make([]GroupReply, len(turn.Replies))
	copy(out, turn.Replies)
	return out
}

func turnHasBoard(turn *GroupTurn) bool {
	if turn == nil {
		return false
	}
	if turn.Took != nil && len(turn.Took.Board) > 0 {
		return true
	}
	for _, r := range turn.Replies {
		if len(r.Board) > 0 {
			return true
		}
	}
	return false
}

func boardGroups(board GroupBoard) map[string][]BoardItem {
	out := map[string][]BoardItem{}
	for _, item := range board.Items {
		out[item.Kind] = append(out[item.Kind], item)
	}
	return out
}

func copyPicks(src map[string]bool) map[string]bool {
	out := maps.Clone(src)
	if out == nil {
		out = map[string]bool{}
	}
	return out
}
