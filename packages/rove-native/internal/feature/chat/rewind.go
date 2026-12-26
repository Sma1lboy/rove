package chat

import (
	"context"
	"errors"
	"path"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
)

// saidMessage is a sent message as the composer takes it back.
type saidMessage struct {
	text  string
	files []feature.Attachment
}

type rewindState struct {
	open    *ui.Signal[bool]
	quote   *ui.Signal[string]
	loading *ui.Signal[bool]
	busy    *ui.Signal[bool]
	failed  *ui.Signal[string]
	err     *ui.Signal[string]
	preview *ui.Signal[*rewindPreview]
	part    *ui.Signal[string]
	hand    *ui.Signal[bool]
	kept    *ui.Signal[bool]
	seq     int

	// The session and message the dialog was opened on; nothing below reads the
	// selected session again.
	target  *session
	tabID   string
	message string
	said    saidMessage

	tabs     map[string]tabRow
	tabsGen  *ui.Signal[int]
	fetching map[string]bool
	flipping map[string]bool
	forking  map[string]bool
	placed   map[string]string
	cancels  map[string]string
	hooked   bool
}

func newRewindState() *rewindState {
	return &rewindState{
		open:     ui.NewSignal(false),
		quote:    ui.NewSignal(""),
		loading:  ui.NewSignal(false),
		busy:     ui.NewSignal(false),
		failed:   ui.NewSignal(""),
		err:      ui.NewSignal(""),
		preview:  ui.NewSignal[*rewindPreview](nil),
		part:     ui.NewSignal("both"),
		hand:     ui.NewSignal(false),
		kept:     ui.NewSignal(false),
		tabs:     map[string]tabRow{},
		tabsGen:  ui.NewSignal(0),
		fetching: map[string]bool{},
		flipping: map[string]bool{},
		forking:  map[string]bool{},
		placed:   map[string]string{},
		cancels:  map[string]string{},
	}
}

func apiCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}

func rewindErrorText(err error) string {
	switch apiCode(err) {
	case "MESSAGE_NOT_FOUND":
		return i18n.Peek("chat.rewind.noPlace")
	case "ENGINE_STILL_RUNNING":
		return i18n.Peek("chat.rewind.notStopped")
	case "PLAN_CHANGED":
		return i18n.Peek("chat.rewind.changed")
	case "CHECKPOINT_UNREACHABLE":
		return i18n.Peek("chat.rewind.unreachable")
	case "NOTHING_CHANGED":
		return i18n.Peek("chat.rewind.nothing")
	}
	return errorText(err)
}

func rewindWhy(reason string) string {
	switch reason {
	case "ENGINE_UNSUPPORTED":
		return i18n.Peek("chat.rewind.engineCannot")
	case "EARLIER_ENGINE":
		return i18n.Peek("chat.rewind.earlierEngine")
	case "NO_CHECKPOINT":
		return i18n.Peek("chat.rewind.noSnapshot")
	case "CHECKPOINT_UNREACHABLE":
		return i18n.Peek("chat.rewind.unreachable")
	}
	return i18n.Peek("chat.rewind.filesCannot")
}

func quoteOf(said saidMessage) string {
	if text := strings.TrimSpace(said.text); text != "" {
		return text
	}
	names := make([]string, 0, len(said.files))
	for _, f := range said.files {
		names = append(names, path.Base(f.Path))
	}
	return strings.Join(names, ", ")
}

func (m *Model) OpenRewind(e *Entry) {
	s := m.current()
	if e == nil || e.Ref == "" || s == nil {
		return
	}
	tabID, ok := m.ownTab(s)
	if !ok {
		return
	}
	st := m.Rewind
	st.target, st.tabID, st.message = s, tabID, e.Ref
	st.said = saidMessage{text: e.Text.Peek(), files: slices.Clone(e.Attachments)}
	st.quote.Set(quoteOf(st.said))
	st.part.Set("both")
	st.hand.Set(false)
	st.kept.Set(false)
	st.busy.Set(false)
	st.err.Set("")
	st.open.Set(true)
	m.loadRewind()
}

func (m *Model) loadRewind() {
	st := m.Rewind
	if st.target == nil {
		return
	}
	st.seq++
	seq := st.seq
	st.loading.Set(true)
	st.failed.Set("")
	st.preview.Set(nil)
	args := map[string]any{"taskId": st.target.id, "tabId": st.tabID, "message": st.message}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var preview rewindPreview
		err := m.do(ctx, "chat.rewindPreview", args, &preview)
		m.dispatch(func() {
			if st.seq != seq || !st.open.Peek() {
				return
			}
			st.loading.Set(false)
			if err != nil {
				st.failed.Set(rewindErrorText(err))
				return
			}
			st.preview.Set(&preview)
		})
	}()
}

func rewindChoices(p *rewindPreview) []string {
	if p == nil {
		return nil
	}
	files := p.Files.Available && slices.ContainsFunc(p.Files.List, func(f rewindFile) bool {
		return f.Reverts || f.Owner == "hand"
	})
	switch {
	case p.Conversation.Available && files:
		return []string{"both", "files", "conversation"}
	case p.Conversation.Available:
		return []string{"conversation"}
	case files:
		return []string{"files"}
	}
	return nil
}

func containsString(list []string, v string) bool { return slices.Contains(list, v) }

// rewindIdle reports that the picked part moves no file.
func rewindIdle(p *rewindPreview, part string, hand bool) bool {
	if part == "conversation" {
		return false
	}
	return !p.Files.Available || !slices.ContainsFunc(p.Files.List, func(f rewindFile) bool {
		return f.Reverts || (hand && f.Owner == "hand")
	})
}

func (m *Model) submitRewind() {
	st := m.Rewind
	p, s := st.preview.Peek(), st.target
	if st.busy.Peek() || p == nil || s == nil {
		return
	}
	choices := rewindChoices(p)
	if len(choices) == 0 {
		return
	}
	part := st.part.Peek()
	if !containsString(choices, part) {
		part = choices[0]
	}
	if part == "files" && rewindIdle(p, part, st.hand.Peek()) {
		return
	}
	args := map[string]any{"taskId": s.id, "tabId": st.tabID, "message": st.message}
	if part != "both" {
		args["only"] = part
	}
	if p.Files.Available && part != "conversation" {
		args["expect"] = p.Files.Token
		if st.hand.Peek() {
			args["includeHand"] = true
		}
	}
	st.busy.Set(true)
	st.err.Set("")
	seq, said := st.seq, st.said
	go func() {
		// No deadline: the rewind goes on in the daemon, and giving up here would
		// lose the text it hands back.
		var reply rewindReply
		err := m.do(context.Background(), "chat.rewind", args, &reply)
		m.dispatch(func() {
			here := st.seq == seq
			if here {
				st.busy.Set(false)
			}
			if err != nil {
				if !here || !st.open.Peek() {
					m.note("rewind", rewindErrorText(err), "error", 0)
					return
				}
				st.err.Set(rewindErrorText(err))
				if apiCode(err) == "PLAN_CHANGED" {
					m.loadRewind()
				}
				return
			}
			var first *saidMessage
			if part != "files" {
				first = &said
			}
			m.backInComposer(s, reply.Queued, first)
			if here {
				st.open.Set(false)
			}
			m.note("rewind", withAside(i18n.Peek("chat.rewind.done"), reply.Aside), "info", asideTimeout(reply.Aside))
			m.reread(s)
			if m.isCurrent(s) {
				m.focusInput()
			}
		})
	}()
}

// backInComposer puts a rewound message and the held ones back into s's own
// draft, then takes the held ones off the queue.
func (m *Model) backInComposer(s *session, held []rewindSetAside, first *saidMessage) {
	st := m.Rewind
	var back []saidMessage
	if first != nil {
		back = append(back, *first)
	}
	for _, q := range held {
		key := s.id + "/" + q.ID
		if st.placed[key] != q.Text {
			text, files := splitMediaRefs(q.Text)
			back = append(back, saidMessage{text, files})
			st.placed[key] = q.Text
		}
		st.cancels[q.ID] = s.id
	}
	if len(back) > 0 {
		draft := s.draft
		if m.isCurrent(s) {
			draft = m.Draft.Peek()
		}
		var texts []string
		var files []feature.Attachment
		for _, said := range back {
			texts = append(texts, said.text)
			files = append(files, said.files...)
		}
		texts = slices.DeleteFunc(append(texts, draft), func(t string) bool { return strings.TrimSpace(t) == "" })
		s.draft = strings.Join(texts, "\n\n")
		m.mergeAttachments(s, files)
		m.syncDraftAsk(s, s.draft)
		if m.isCurrent(s) {
			m.Draft.Set(s.draft)
			m.Attachments.Set(slices.Clone(s.attachments))
			m.syncDraftAskSignal(s)
		}
		m.persistChat()
	}
	m.cancelAside()
}

// cancelAside drops queue entries whose text is already back; what fails is
// retried when the bridge reopens.
func (m *Model) cancelAside() {
	st := m.Rewind
	for id, taskID := range st.cancels {
		delete(st.cancels, id)
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cancel()
			err := m.do(ctx, "queue.cancel", map[string]any{"id": id, "taskId": taskID}, nil)
			if apiCode(err) == "NOT_CONNECTED" {
				m.dispatch(func() { st.cancels[id] = taskID })
			}
		}()
	}
}

// reread reloads s after its history moved, keeping the thread on screen.
func (m *Model) reread(s *session) {
	if !m.isCurrent(s) {
		s.loaded = false
		return
	}
	m.stopLive(s, true)
	s.gen++
	s.loading = true
	gen := s.gen
	args := map[string]any{"taskId": s.id, "limit": pageSize}
	if s.tabID != "" {
		args["tab"] = s.tabID
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var read bridge.TranscriptRead
		err := m.do(ctx, "output.read", args, &read)
		m.dispatch(func() {
			if gen == s.gen && !m.isCurrent(s) {
				s.loading, s.loaded = false, false
				return
			}
			m.finishLoad(s, gen, read, err)
		})
	}()
}
