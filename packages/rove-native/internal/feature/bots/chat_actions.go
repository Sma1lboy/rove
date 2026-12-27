package bots

import (
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type chatScreen struct {
	app    *state.App
	m      *Model
	id     string
	thread string
	md     *markdown.Options
	list   *ui.ListElement[chatRow, string]
	rows   []chatRow

	listRev *ui.Signal[int]
	backKey string
	backEnd bool
}

func newChatScreen(app *state.App, m *Model, id string) *chatScreen {
	return &chatScreen{app: app, m: m, id: id, md: chatMD(app), listRev: ui.NewSignal(0)}
}

func (v *chatScreen) key(name string) string {
	if v.thread != "" {
		return "chat-thread:" + name
	}
	return "chat:" + name
}

func (v *chatScreen) draftKey() string { return groupDraftKey(v.id, v.thread) }

func (v *chatScreen) liveText(ref string) string {
	m := v.m
	th := m.Thread.Get()
	m.History.Get()
	turns := m.chatShownTurns(v.id)
	if th.Turn != nil {
		turns = append(turns, chatWithRunAsks(*th.Turn, th.Runs))
	}
	return chatRowText(turns, ref)
}

func (v *chatScreen) reply(msg chatMsg) {
	c := chatOf(v.m)
	quote := &GroupQuote{Ref: msg.Ref, Excerpt: msg.Text}
	if msg.Who != nil {
		who := *msg.Who
		quote.Member = &who
	}
	c.replies[v.draftKey()] = quote
	c.focusKey = v.draftKey()
	c.bump()
}

func (v *chatScreen) openThread(msg chatMsg) {
	openGroupThread(v.m, msg.Ref, "")
}

func (v *chatScreen) toBoard(msg chatMsg) {
	m := v.m
	text := strings.Join(strings.Fields(msg.Text), " ")
	if r := []rune(text); len(r) > 280 {
		text = string(r[:280])
	}
	var reply struct {
		Same bool `json:"same"`
	}
	v.sendInto("board-add:"+msg.Ref, "bots.boardAdd", map[string]any{"id": v.id, "kind": "point", "text": text, "from": msg.Ref}, &reply, func(err error) {
		switch {
		case err != nil && strings.Contains(kit.ErrorText(err), "Board full"):
			m.chatToast("error", chatFill(i18n.Peek("botchat.boardFull"), "max", strconv.Itoa(chatBoardItems)))
		case err != nil:
			m.chatToast("error", i18n.Peek("botchat.boardError"))
		case reply.Same:
			m.chatToast("", i18n.Peek("botchat.boardSame"))
		default:
			m.chatToast("", i18n.Peek("botchat.addedToBoard"))
		}
		m.loadBoard(v.id)
	})
}

func (v *chatScreen) stopMember(seq int, member GroupMember) {
	m := v.m
	v.send("stop:"+v.id+":"+member.TaskID, "bots.groupStop", map[string]any{"id": v.id, "seq": seq, "member": member.TaskID}, func(err error) {
		if err != nil {
			m.chatToast("error", i18n.Peek("botchat.stopError"))
		} else {
			m.chatToast("", chatFill(i18n.Peek("botchat.memberStopped"), "name", member.Name))
		}
		m.loadGroup(v.id, false)
	})
}

func (v *chatScreen) stopAll(seq int) {
	m := v.m
	v.send("stop-all:"+v.id, "bots.groupStop", map[string]any{"id": v.id, "seq": seq}, func(err error) {
		if err != nil {
			m.chatToast("error", i18n.Peek("botchat.stopError"))
		}
		m.loadGroup(v.id, false)
	})
}

func (v *chatScreen) indexOf(match func(chatRow) bool) int {
	return slices.IndexFunc(v.rows, match)
}

func (v *chatScreen) flash(ref string) bool {
	i := v.indexOf(func(r chatRow) bool { return r.Kind == "msg" && r.Msg.Ref == ref })
	if i < 0 || v.list == nil {
		return false
	}
	v.list.ScrollTo(i, s.Center, ui.Smooth)
	m, c := v.m, chatOf(v.m)
	c.flash = ref
	c.bump()
	time.AfterFunc(1600*time.Millisecond, func() {
		m.post(func() {
			if c.flash == ref {
				c.flash = ""
				c.bump()
			}
		})
	})
	return true
}

func (v *chatScreen) reveal(ref string) {
	if v.flash(ref) {
		return
	}
	m := v.m
	if chatOf(m).peek == nil && v.list != nil {
		v.backEnd = v.list.AtEnd()
		first, _ := v.list.Visible()
		if first >= 0 && first < len(v.rows) {
			v.backKey = v.rows[first].Key
		}
	}
	m.chatPeekOpen(v.id, ref, func(found chatFound, thread string) {
		switch found {
		case chatMissing:
			m.chatToast("", i18n.Peek("botchat.quoteMissing"))
		case chatFailedPeek:
			m.chatToast("error", i18n.Peek("botchat.jumpFailed"))
		case chatInThread:
			openGroupThread(m, thread, ref)
		default:
			m.post(func() { v.flash(ref) })
		}
	})
}

func (v *chatScreen) unpeek() {
	m := v.m
	m.chatPeekClose()
	m.post(func() {
		if v.list == nil {
			return
		}
		if v.backEnd {
			v.list.ScrollToEnd()
			return
		}
		if i := v.indexOf(func(r chatRow) bool { return r.Key == v.backKey }); i >= 0 {
			v.list.ScrollTo(i, s.Start)
		}
	})
}

func (v *chatScreen) toLatest() {
	if v.list != nil {
		v.list.ScrollToEnd()
	}
}
