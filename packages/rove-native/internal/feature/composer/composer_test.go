package composer

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"image"
	"image/color"
	"image/png"
	"os"
	"runtime"
	"sync"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/transfer"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func testApp() *state.App {
	return state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
}

func tinyPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for y := 0; y < 8; y++ {
		for x := 0; x < 8; x++ {
			img.Set(x, y, color.NRGBA{R: 200, G: 110, B: 60, A: 255})
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

type fakeBridge struct {
	mu      sync.Mutex
	ops     []string
	args    []map[string]any
	handler func(op string, args map[string]any) (any, error)
}

func (f *fakeBridge) do(ctx context.Context, op string, args any, out any) error {
	raw, _ := json.Marshal(args)
	var argMap map[string]any
	_ = json.Unmarshal(raw, &argMap)
	f.mu.Lock()
	f.ops = append(f.ops, op)
	f.args = append(f.args, argMap)
	f.mu.Unlock()
	res, err := f.handler(op, argMap)
	if err != nil {
		return err
	}
	if out == nil {
		return nil
	}
	b, err := json.Marshal(res)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (f *fakeBridge) calls(op string) []map[string]any {
	f.mu.Lock()
	defer f.mu.Unlock()
	var out []map[string]any
	for i, o := range f.ops {
		if o == op {
			out = append(out, f.args[i])
		}
	}
	return out
}

type harness struct {
	t      *testing.T
	app    *state.App
	sc     *composerState
	fb     *fakeBridge
	reg    *feature.Registry
	draft  *ui.Signal[string]
	atts   *ui.Signal[[]feature.Attachment]
	posts  chan func()
	sent   chan string
	byTask map[string][]feature.Attachment
	drafts map[string]string
	reqed  int
	editor *ui.TextAreaElement
	input  ui.Element
	handle feature.ComposerHandle
	tt     *ui.Tester
}

func newHarnessWith(t *testing.T, fb *fakeBridge, view func(*harness) func()) *harness {
	t.Helper()
	app := testApp()
	h := &harness{
		t:      t,
		app:    app,
		fb:     fb,
		draft:  ui.NewSignal(""),
		atts:   ui.NewSignalFunc([]feature.Attachment(nil), nil),
		posts:  make(chan func(), 64),
		sent:   make(chan string, 8),
		byTask: map[string][]feature.Attachment{},
		drafts: map[string]string{},
	}
	h.reg = &feature.Registry{}
	Register(h.reg)
	h.handle = feature.ComposerHandle{
		TaskID: func() string { return h.app.Selected.Peek() },
		Draft:  func() string { return h.draft.Get() },
		SetDraft: func(text string) {
			h.drafts[h.app.Selected.Peek()] = text
			h.draft.Set(text)
		},
		SetDraftFor: func(taskID, text string) {
			h.drafts[taskID] = text
			if h.app.Selected.Peek() == taskID {
				h.draft.Set(text)
			}
		},
		Insert: func(text string) {
			if h.editor != nil && h.editor.Valid() {
				start, end := h.editor.TextSelection()
				h.editor.ReplaceText(start, end, text)
				h.drafts[h.app.Selected.Peek()] = h.draft.Peek()
				return
			}
			h.handle.SetDraft(h.draft.Peek() + text)
		},
		Caret: func() int {
			if h.editor != nil && h.editor.Valid() {
				start, _ := h.editor.TextSelection()
				return start
			}
			return len([]rune(h.draft.Peek()))
		},
		Select: func(start, end int) {
			if h.editor != nil && h.editor.Valid() {
				h.editor.SetTextSelection(start, end)
			}
		},
		Focus: func() {
			if h.input.Valid() {
				h.input.Focus()
			}
		},
		Composing: func() bool {
			return h.editor != nil && h.editor.Valid() && h.editor.Composing()
		},
		Send: func() {
			text := h.draft.Peek()
			if text == "" {
				return
			}
			h.sent <- text
			h.drafts[h.app.Selected.Peek()] = ""
			h.draft.Set("")
			h.byTask[h.app.Selected.Peek()] = nil
			h.publishAtts()
		},
		Sending:       func() bool { return false },
		Attachments:   func() []feature.Attachment { return h.atts.Get() },
		AddAttachment: func(a feature.Attachment) { h.handle.AddAttachmentFor(h.app.Selected.Peek(), a) },
		AddAttachmentFor: func(taskID string, a feature.Attachment) {
			if a.ID == "" {
				a.ID = "att-" + taskID + "-" + a.Name
			}
			h.byTask[taskID] = append(h.byTask[taskID], a)
			if h.app.Selected.Peek() == taskID {
				h.publishAtts()
			}
		},
		RemoveAttachment: func(id string) {
			h.handle.RemoveAttachmentsFor(h.app.Selected.Peek(), []string{id})
		},
		RemoveAttachmentsFor: func(taskID string, ids []string) {
			drop := map[string]bool{}
			for _, id := range ids {
				drop[id] = true
			}
			var kept []feature.Attachment
			for _, a := range h.byTask[taskID] {
				if !drop[a.ID] {
					kept = append(kept, a)
				}
			}
			h.byTask[taskID] = kept
			if h.app.Selected.Peek() == taskID {
				h.publishAtts()
			}
		},
		ClearAttachments: func() {
			h.byTask[h.app.Selected.Peek()] = nil
			h.publishAtts()
		},
	}
	sc := stateOf(app)
	sc.request = func(ctx context.Context, op string, args any, out any) error {
		return h.fb.do(ctx, op, args, out)
	}
	sc.post = func(fn func()) { h.posts <- fn }
	sc.clip = func() ([]byte, []string) { return systemClipboard() }
	h.sc = sc
	if view == nil {
		view = func(h *harness) func() { return h.view }
	}
	h.tt = ui.NewTester(view(h), 900, 720)
	h.tt.Frame()
	return h
}

func newHarness(t *testing.T, fb *fakeBridge) *harness {
	return newHarnessWith(t, fb, nil)
}

func (h *harness) publishAtts() {
	h.atts.Set(append([]feature.Attachment(nil), h.byTask[h.app.Selected.Peek()]...))
}

func (h *harness) view() {
	ui.Watch(h.app.Selected.Get, func(id, prev string) {
		if prev != "" {
			h.drafts[prev] = h.draft.Peek()
		}
		h.draft.Set(h.drafts[id])
		h.publishAtts()
	})
	ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		card := ui.Column().Style(s.Width(s.Fill), s.MaxWidth(784), s.Padding(2))
		card.Children(func() {
			for _, area := range h.reg.ComposerAreas() {
				area.View(h.app, h.handle)
			}
			ta := ui.TextAreaBase(h.draft)
			h.editor = ta
			ta.Lines(1, 8).
				Placeholder(func() string { return i18n.T("chat.placeholder") }).
				OnTextKey(func(k ui.TextKey) bool {
					if h.editor != nil && h.editor.Valid() && h.editor.Composing() {
						return false
					}
					ck := feature.ComposerKey{Key: k.Key, Mods: k.Mods}
					for _, hook := range h.reg.ComposerKeyHooks() {
						if hook.Handle(h.app, h.handle, ck) {
							return true
						}
					}
					if k.Key == ui.KeyEnter && k.Mods == 0 {
						h.handle.Send()
						return true
					}
					return false
				}).
				OnChange(func() {
					for _, hook := range h.reg.ComposerKeyHooks() {
						if hook.Handle(h.app, h.handle, feature.ComposerKey{}) {
							break
						}
					}
					h.drafts[h.app.Selected.Peek()] = h.draft.Peek()
				}).
				Key("composer-input").
				Label(func() string { return i18n.T("chat.placeholder") }).
				Ref(&h.input).
				Focus()
			ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
				for _, c := range h.reg.ComposerControls() {
					if !c.End {
						c.View(h.app, h.handle)
					}
				}
				ui.Box().Style(s.Grow(1))
				for _, c := range h.reg.ComposerControls() {
					if c.End {
						c.View(h.app, h.handle)
					}
				}
			})
		})
		for _, p := range h.reg.ComposerPopups() {
			p.View(h.app, h.handle, card)
		}
	})
}

func (h *harness) pump() {
	for {
		select {
		case fn := <-h.posts:
			fn()
			h.tt.Frame()
		default:
			return
		}
	}
}

func (h *harness) waitFor(cond func() bool) {
	h.t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for {
		h.pump()
		if cond() {
			return
		}
		if time.Now().After(deadline) {
			h.t.Fatalf("timed out; ops=%v", h.fb.ops)
		}
		runtime.Gosched()
	}
}

func (h *harness) focus() {
	h.t.Helper()
	if err := h.tt.Focus(i18n.T("chat.placeholder")); err != nil {
		h.t.Fatal(err)
	}
}

func TestPickerTriggerAndRanking(t *testing.T) {
	cases := []struct {
		text  string
		caret int
		kind  string
		query string
		from  int
		ok    bool
	}{
		{"/", -1, "slash", "", 0, true},
		{"/cle", -1, "slash", "cle", 0, true},
		{"/clear now", -1, "", "", 0, false},
		{" @ma", -1, "at", "ma", 1, true},
		{"@", -1, "at", "", 0, true},
		{"hi@there", -1, "", "", 0, false},
		{"你好 @主", -1, "at", "主", 3, true},
		{"/cl more", 3, "slash", "cl", 0, true},
	}
	for _, tc := range cases {
		tr, ok := pickerTrigger(tc.text, tc.caret)
		if ok != tc.ok || (ok && (tr.Kind != tc.kind || tr.Query != tc.query || tr.From != tc.from)) {
			t.Errorf("pickerTrigger(%q,%d) = %+v,%v want %s/%q/%d,%v", tc.text, tc.caret, tr, ok, tc.kind, tc.query, tc.from, tc.ok)
		}
	}

	files := []string{"src/main.ts", "main.go", "docs/main-guide.md", "zzz.ts"}
	items := rankFiles("main", files)
	if len(items) == 0 || items[0].Name != "main.go" || items[0].Insert != "@main.go " {
		t.Fatalf("ranked files = %+v", items)
	}
	if items[1].Name != "main.ts" {
		t.Fatalf("second ranked file = %+v", items[1])
	}
	cmds := []commandEntry{
		{Name: "deploy", Source: "project", Description: "ship it"},
		{Name: "compact", Source: "builtin"},
		{Name: "fix", Source: "user", Description: "compact things"},
	}
	ranked := rankCommands("comp", cmds)
	if len(ranked) != 2 || ranked[0].Name != "/compact" || ranked[1].Name != "/fix" {
		t.Fatalf("ranked commands = %+v", ranked)
	}
}

func TestPickerKeyboardFlowAndIME(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "commands.list":
			return map[string]any{"commands": []map[string]any{
				{"name": "alpha", "source": "project", "description": "first"},
				{"name": "beta", "source": "project", "description": "second"},
				{"name": "gamma", "source": "project", "description": "third"},
			}}, nil
		case "files.list":
			return map[string]any{"files": []string{"README.md", "src/main.ts", "docs/guide.md"}}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Engine: &bridge.Engine{ID: "claude"}}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.focus()

	h.tt.Type("/")
	h.waitFor(func() bool { return h.sc.open.Peek() && len(h.sc.items.Peek()) == 3 })
	if !h.tt.HasText("/alpha") || !h.tt.HasText("/beta") || !h.tt.HasText("命令") {
		t.Fatalf("picker texts = %q", h.tt.Texts())
	}
	h.tt.Key(0, ui.KeyDown)
	h.tt.Key(0, ui.KeyEnter)
	if got := h.draft.Peek(); got != "/beta " {
		t.Fatalf("selected command draft = %q, want /beta ", got)
	}
	if h.sc.open.Peek() {
		t.Fatal("picker stayed open after accepting")
	}

	h.handle.SetDraft("")
	h.tt.Frame()
	if err := h.tt.Click(i18n.T("chat.placeholder")); err != nil {
		h.focus()
	}
	h.focus()
	h.tt.Type("@")
	h.waitFor(func() bool { return len(h.sc.items.Peek()) > 0 })
	if h.sc.items.Peek()[0].Name != "README.md" {
		t.Fatalf("file order = %+v", h.sc.items.Peek())
	}
	h.tt.Key(0, ui.KeyDown)
	h.tt.Key(0, ui.KeyTab)
	if got := h.draft.Peek(); got != "@src/main.ts " {
		t.Fatalf("Tab accepted %q, want @src/main.ts ", got)
	}

	h.handle.SetDraft("@")
	h.tt.Frame()
	h.waitFor(func() bool { return h.sc.open.Peek() && len(h.sc.items.Peek()) == 3 })
	h.tt.Key(0, ui.KeyEscape)
	if h.sc.open.Peek() {
		t.Fatal("Escape did not dismiss the picker")
	}
	if got := h.draft.Peek(); got != "@" {
		t.Fatalf("Escape changed draft to %q", got)
	}
	h.tt.Key(0, ui.KeyEnter)
	if got := <-h.sent; got != "@" {
		t.Fatalf("Enter with picker dismissed sent %q", got)
	}
	h.tt.Frame()

	h.tt.Type("@zzzz")
	h.waitFor(func() bool { return h.sc.open.Peek() && !h.sc.loading.Peek() && len(h.sc.items.Peek()) == 0 })
	if !h.tt.HasText(i18n.T("composer.pickNone")) {
		t.Fatalf("empty picker texts = %q", h.tt.Texts())
	}
	h.tt.Key(0, ui.KeyEnter)
	if got := <-h.sent; got != "@zzzz" {
		t.Fatalf("Enter with no match sent %q", got)
	}
	h.tt.Frame()

	h.handle.SetDraft("")
	h.tt.Frame()
	h.focus()
	h.tt.Compose("ni", 2)
	if h.sc.open.Peek() || h.draft.Peek() != "" {
		t.Fatalf("composition opened picker or changed draft: %q", h.draft.Peek())
	}
	h.tt.Key(0, ui.KeyEnter)
	select {
	case got := <-h.sent:
		t.Fatalf("Enter during composition sent %q", got)
	default:
	}
	h.tt.Type("你")
	if h.draft.Peek() != "你" || h.sc.open.Peek() {
		t.Fatalf("committed draft = %q open=%v", h.draft.Peek(), h.sc.open.Peek())
	}
	h.tt.Key(0, ui.KeyEnter)
	if got := <-h.sent; got != "你" {
		t.Fatalf("Enter after composition sent %q", got)
	}
	if u := h.tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}

func TestAttachmentUploadLandsOnOriginSession(t *testing.T) {
	data := tinyPNG(t)
	release := make(chan struct{})
	var started sync.Once
	startedCh := make(chan struct{})
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "engines.list", "session.model", "queue.list":
			return map[string]any{}, nil
		case "attachment.put":
			started.Do(func() { close(startedCh) })
			<-release
			return map[string]any{"path": "/tmp/attachments/attach-1-a.png", "kind": "image", "bytes": len(data)}, nil
		case "attachment.get":
			return map[string]any{"base64": base64.StdEncoding.EncodeToString(data)}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One"}, {ID: "t2", Title: "Two"}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.focus()

	h.tt.SetClipboardData(transfer.New(transfer.NewItem(transfer.Bytes(transfer.PNG, data))))
	h.tt.Key(ui.Cmd, ui.KeyV)
	h.waitFor(func() bool { return len(h.sc.pending["t1"]) == 1 })
	if !h.tt.HasText("pasted-image.png") && len(h.sc.pendingSig.Peek()) != 1 {
		t.Fatalf("pending attachment missing: %q", h.tt.Texts())
	}
	select {
	case <-startedCh:
	case <-time.After(2 * time.Second):
		t.Fatal("attachment.put never started")
	}

	app.Selected.Set("t2")
	h.tt.Frame()
	if len(h.sc.pendingSig.Peek()) != 0 {
		t.Fatal("t1 pending upload leaked into t2")
	}
	close(release)
	h.waitFor(func() bool { return len(h.byTask["t1"]) == 1 && len(h.sc.pending["t1"]) == 0 })

	if len(h.byTask["t2"]) != 0 {
		t.Fatalf("attachment landed on t2: %+v", h.byTask["t2"])
	}
	got := h.byTask["t1"][0]
	if got.Path != "/tmp/attachments/attach-1-a.png" || got.Kind != "image" || got.Name != "pasted-image.png" {
		t.Fatalf("attachment = %+v", got)
	}
	puts := fb.calls("attachment.put")
	if len(puts) != 1 || puts[0]["task"] != "t1" {
		t.Fatalf("attachment.put args = %+v", puts)
	}
	if _, ok := h.sc.thumbs["/tmp/attachments/attach-1-a.png"]; !ok {
		t.Fatal("pasted image thumbnail was not kept")
	}

	h.handle.AddAttachmentFor("t1", feature.Attachment{Name: "restored.png", Path: "/tmp/attachments/attach-2-b.png", Kind: "image"})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return len(h.atts.Peek()) == 2 && len(fb.calls("attachment.get")) == 1 })
	if args := fb.calls("attachment.get")[0]; args["taskId"] != "t1" || args["path"] != "/tmp/attachments/attach-2-b.png" {
		t.Fatalf("attachment.get args = %+v", args)
	}
	h.tt.Frame()
	remove := "移除 pasted-image.png"
	if !h.tt.HasText(remove) {
		found := false
		for _, text := range h.tt.Texts() {
			if text == "pasted-image.png" || text == "PNG" {
				found = true
			}
		}
		if !found {
			t.Fatalf("attachment card missing: %q", h.tt.Texts())
		}
	}
	if err := h.tt.Click(remove); err != nil {
		t.Fatalf("click remove: %v (texts %q)", err, h.tt.Texts())
	}
	if len(h.byTask["t1"]) != 1 {
		t.Fatalf("remove left attachments: %+v", h.byTask["t1"])
	}
}

func TestQueueSendFailureKeepsDraftAndQueueShows(t *testing.T) {
	var mu sync.Mutex
	fail := true
	setFail := func(v bool) {
		mu.Lock()
		fail = v
		mu.Unlock()
	}
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "engines.list", "session.model":
			return map[string]any{}, nil
		case "queue.list":
			mu.Lock()
			queued := !fail
			mu.Unlock()
			items := []map[string]any{}
			if queued {
				items = append(items, map[string]any{"id": "q-7", "taskId": "t1", "tabId": "tab-1", "text": "新排队的消息", "waits": "turn"})
			}
			return map[string]any{"items": items}, nil
		case "tab.send":
			mu.Lock()
			f := fail
			mu.Unlock()
			if f {
				return nil, errors.New("connection lost")
			}
			return map[string]any{"delivered": false, "queued": true, "queueId": "q-7"}, nil
		case "queue.cancel":
			mu.Lock()
			fail = true
			mu.Unlock()
			return map[string]any{"cancelled": true}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{
		ID: "t1", Title: "One",
		RowStatus: &bridge.RowStatus{Kind: "running"},
	}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.focus()

	h.handle.SetDraft("排队消息")
	h.handle.AddAttachmentFor("t1", feature.Attachment{Name: "notes.txt", Path: "/tmp/notes.txt", Kind: "file"})
	h.tt.Frame()
	h.tt.Key(ui.Cmd, ui.KeyEnter)
	h.waitFor(func() bool { return len(fb.calls("tab.send")) == 1 && !h.sc.queuing["t1"] })
	h.pump()
	if got := h.draft.Peek(); got != "排队消息" {
		t.Fatalf("draft after failed queue send = %q", got)
	}
	if len(h.atts.Peek()) != 1 {
		t.Fatalf("attachments after failed queue send = %+v", h.atts.Peek())
	}
	args := fb.calls("tab.send")[0]
	if args["queue"] != true || args["taskId"] != "t1" || args["tabId"] != "tab-1" {
		t.Fatalf("tab.send args = %+v", args)
	}
	if args["prompt"] != "排队消息\nfiles[0]: /tmp/notes.txt" {
		t.Fatalf("tab.send prompt = %q", args["prompt"])
	}

	setFail(false)
	h.tt.Key(ui.Cmd, ui.KeyEnter)
	h.waitFor(func() bool {
		return len(fb.calls("tab.send")) == 2 && !h.sc.queuing["t1"] && len(h.sc.queueSig.Peek()) == 1
	})
	h.pump()
	if got := h.draft.Peek(); got != "" {
		t.Fatalf("draft after queued send = %q", got)
	}
	if len(h.atts.Peek()) != 0 {
		t.Fatalf("attachments after queued send = %+v", h.atts.Peek())
	}
	h.tt.Frame()
	if !h.tt.HasText("新排队的消息") {
		t.Fatalf("queued row missing: %q", h.tt.Texts())
	}
	if err := h.tt.Click(i18n.T("composer.queueEdit")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(h.sc.queueSig.Peek()) == 0 && h.draft.Peek() == "新排队的消息" })
	if h.sc.modelOpen.Peek() || h.sc.effortOpen.Peek() {
		t.Fatal("queue edit opened a menu")
	}

	h.handle.SetDraft("直接发送")
	h.tt.Frame()
	h.tt.Key(0, ui.KeyEnter)
	if got := <-h.sent; got != "直接发送" {
		t.Fatalf("plain Enter sent %q", got)
	}
}

func TestModelMenuEscapeClosesMenuBeforeStopping(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "engines.list":
			return map[string]any{"engines": []map[string]any{{
				"id": "claude", "name": "Claude Code", "protocol": "claude", "acceptsModel": true,
				"models": []map[string]any{{"id": "claude-sonnet-4-5", "label": "Sonnet 4.5"}},
			}}}, nil
		case "session.model":
			return map[string]any{"engine": "claude", "model": "claude-sonnet-4-5"}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	h.app.Conn.Set(state.Conn{Status: state.Open})
	h.app.Tasks.Set([]bridge.TaskRow{{
		ID: "t1", Title: "One", Engine: &bridge.Engine{ID: "claude"},
		RowStatus: &bridge.RowStatus{Kind: "running"},
	}})
	h.app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return h.sc.modelSig.Peek().Loaded })
	h.focus()
	if err := h.tt.Click("模型: Sonnet 4.5"); err != nil {
		t.Fatal(err)
	}
	if !h.sc.modelOpen.Peek() {
		t.Fatal("model menu did not open")
	}
	h.tt.Key(0, ui.KeyEscape)
	if h.sc.modelOpen.Peek() {
		t.Fatal("Escape did not close the model menu")
	}
	if len(fb.calls("tab.interrupt")) != 0 {
		t.Fatal("Escape closed the menu and stopped the turn")
	}
	h.tt.Frame()
	h.tt.Key(0, ui.KeyEscape)
	h.waitFor(func() bool { return len(fb.calls("tab.interrupt")) == 1 })
}

func TestDroppedFileUploadsThroughBridge(t *testing.T) {
	data := []byte("hello attachment")
	content := base64.StdEncoding.EncodeToString(data)
	dir := t.TempDir()
	path := dir + "/notes.txt"
	if err := writeFile(path, data); err != nil {
		t.Fatal(err)
	}
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "engines.list", "session.model", "queue.list":
			return map[string]any{}, nil
		case "attachment.put":
			if args["data"] != content || args["name"] != "notes.txt" || args["task"] != "t1" {
				t.Errorf("attachment.put args = %+v", args)
			}
			return map[string]any{"path": "/tmp/attachments/attach-9-notes.txt", "kind": "file", "bytes": len(data)}, nil
		case "tab.send":
			return map[string]any{"delivered": true}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	h.app.Conn.Set(state.Conn{Status: state.Open})
	h.app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One"}})
	h.app.Selected.Set("t1")
	h.tt.Frame()
	for _, drop := range h.reg.ComposerDrops() {
		drop.Handle(h.app, h.handle, []string{path})
	}
	h.waitFor(func() bool { return len(h.byTask["t1"]) == 1 })
	got := h.byTask["t1"][0]
	if got.Name != "notes.txt" || got.Path != "/tmp/attachments/attach-9-notes.txt" || got.Kind != "file" {
		t.Fatalf("dropped attachment = %+v", got)
	}
	h.tt.Frame()
	h.focus()
	h.tt.Key(0, ui.KeyEnter)
	h.waitFor(func() bool { return len(fb.calls("tab.send")) == 1 && len(h.byTask["t1"]) == 0 })
	if args := fb.calls("tab.send")[0]; args["prompt"] != "files[0]: /tmp/attachments/attach-9-notes.txt" || args["queue"] != nil {
		t.Fatalf("attachment-only send args = %+v", args)
	}
}

func TestMultipartAttachmentUpload(t *testing.T) {
	data := bytes.Repeat([]byte{0x89, 0x50, 0x4e, 0x47}, (1<<20)/4+1)
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if op != "attachment.part" {
			return map[string]any{}, nil
		}
		if args["offset"] == float64(0) {
			if args["done"] != false || args["upload"] != nil {
				t.Errorf("first part args = %v/%v/%v", args["done"], args["upload"], args["offset"])
			}
			return map[string]any{"upload": "abcdef01", "bytes": 1 << 20}, nil
		}
		if args["upload"] != "abcdef01" || args["done"] != true {
			t.Errorf("second part args = %+v", args)
		}
		return map[string]any{"path": "/tmp/attachments/attach-10-big.png", "kind": "image", "bytes": len(data)}, nil
	}}
	h := newHarness(t, fb)
	h.sc.request = func(ctx context.Context, op string, args any, out any) error {
		return fb.do(ctx, op, args, out)
	}
	path, kind, err := h.sc.putAttachment("t1", "big.png", "image/png", data)
	if err != nil {
		t.Fatal(err)
	}
	if path != "/tmp/attachments/attach-10-big.png" || kind != "image" {
		t.Fatalf("upload = %q %q", path, kind)
	}
	if calls := fb.calls("attachment.part"); len(calls) != 2 {
		t.Fatalf("parts = %d", len(calls))
	}
}

func writeFile(path string, data []byte) error {
	return os.WriteFile(path, data, 0o600)
}

func TestModelChipSetsEnginePins(t *testing.T) {
	var mu sync.Mutex
	model := "claude-sonnet-4-5"
	effort := ""
	current := func() (string, string) {
		mu.Lock()
		defer mu.Unlock()
		return model, effort
	}
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "engines.list":
			return map[string]any{"engines": []map[string]any{{
				"id": "claude", "name": "Claude Code", "protocol": "claude",
				"acceptsModel": true,
				"models":       []map[string]any{{"id": "claude-sonnet-4-5", "label": "Sonnet 4.5"}, {"id": "claude-opus-4-1", "label": "Opus 4.1"}},
				"effortLevels": []string{"low", "high"},
			}}}, nil
		case "session.model":
			m, e := current()
			reply := map[string]any{"engine": "claude", "model": m, "source": "configured"}
			if e != "" {
				reply["effort"] = e
			}
			return reply, nil
		case "tab.setEngine":
			mu.Lock()
			if v, ok := args["model"].(string); ok {
				model = v
			}
			if v, ok := args["effort"].(string); ok {
				effort = v
			}
			mu.Unlock()
			return map[string]any{}, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Engine: &bridge.Engine{ID: "claude"}}})
	app.Selected.Set("t1")
	h.tt.Frame()

	h.waitFor(func() bool { return h.sc.modelSig.Peek().Loaded })
	h.tt.Frame()
	if !h.tt.HasText("模型: Sonnet 4.5") || !h.tt.HasText("思考强度: 默认") {
		t.Fatalf("chips missing: %q", h.tt.Texts())
	}
	if err := h.tt.Click("模型: Sonnet 4.5"); err != nil {
		t.Fatal(err)
	}
	h.tt.Frame()
	if err := h.tt.Click("Opus 4.1"); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool {
		m, _ := current()
		return m == "claude-opus-4-1" && h.sc.modelSig.Peek().Model == "claude-opus-4-1"
	})
	if args := fb.calls("tab.setEngine")[0]; args["model"] != "claude-opus-4-1" || args["when"] != "now" {
		t.Fatalf("tab.setEngine args = %+v", args)
	}
	h.tt.Frame()
	if !h.tt.HasText("模型: Opus 4.1") {
		t.Fatalf("model chip did not update: %q", h.tt.Texts())
	}
	if err := h.tt.Click("思考强度: 默认"); err != nil {
		t.Fatal(err)
	}
	h.tt.Frame()
	if err := h.tt.Click("low"); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool {
		_, e := current()
		return e == "low" && h.sc.modelSig.Peek().Effort == "low"
	})
}
