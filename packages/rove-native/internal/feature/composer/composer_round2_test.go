package composer

import (
	"encoding/hex"
	"errors"
	"math"
	"runtime"
	"strings"
	"sync"
	"testing"
	"time"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func (h *harness) waitToast(t *testing.T, timeout time.Duration, ch <-chan string) string {
	t.Helper()
	deadline := time.Now().Add(timeout)
	for {
		h.pump()
		select {
		case got := <-ch:
			return got
		default:
		}
		if time.Now().After(deadline) {
			t.Fatal("timed out waiting for toast")
		}
		runtime.Gosched()
	}
}

func baseOps(op string, args map[string]any, reply map[string]any) (any, bool) {
	switch op {
	case "engines.list":
		return map[string]any{"engines": []map[string]any{{
			"id": "claude", "name": "Claude Code", "protocol": "claude", "acceptsModel": true,
			"models":       []map[string]any{{"id": "claude-sonnet-4-5", "label": "Sonnet 4.5"}},
			"effortLevels": []string{"low", "high"},
		}}}, true
	case "session.model":
		return map[string]any{"engine": "claude", "model": "claude-sonnet-4-5", "source": "configured"}, true
	case "queue.list":
		return map[string]any{"items": []map[string]any{}}, true
	case "context.usage":
		return map[string]any{"meter": nil}, true
	case "live.subscribe", "live.unsubscribe":
		return map[string]any{"live": nil}, true
	}
	return reply, false
}

func TestSplitAttachments(t *testing.T) {
	clean, atts := splitAttachments("  第一行\nfiles[0]: /tmp/attach-20260101-abc-notes.txt\nimages[1]: /tmp/attach-20260101-abc-shot.png\npdf[2]: /tmp/doc.pdf\n最后")
	if clean != "第一行\n最后" {
		t.Fatalf("clean text = %q", clean)
	}
	if len(atts) != 3 {
		t.Fatalf("attachments = %+v", atts)
	}
	if atts[0].Name != "notes.txt" || atts[0].Path != "/tmp/attach-20260101-abc-notes.txt" || atts[0].Kind != "file" {
		t.Fatalf("file attachment = %+v", atts[0])
	}
	if atts[1].Name != "shot.png" || atts[1].Kind != "image" {
		t.Fatalf("image attachment = %+v", atts[1])
	}
	if atts[2].Name != "doc.pdf" || atts[2].Kind != "pdf" {
		t.Fatalf("pdf attachment = %+v", atts[2])
	}
	plain, none := splitAttachments("没有附件")
	if plain != "没有附件" || len(none) != 0 {
		t.Fatalf("plain split = %q %+v", plain, none)
	}
}

func TestTaskProtocolPrefersEngineProtocol(t *testing.T) {
	app := testApp()
	app.Tasks.Set([]bridge.TaskRow{{
		ID:     "t1",
		Engine: &bridge.Engine{ID: "claude", Name: "Claude Code", Protocol: "claude-code"},
	}})
	if got := taskProtocol(app, "t1"); got != "claude-code" {
		t.Fatalf("taskProtocol = %q", got)
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t2", Engine: &bridge.Engine{ID: "claude"}}})
	if got := taskProtocol(app, "t2"); got != "claude" {
		t.Fatalf("taskProtocol fallback = %q", got)
	}
}

func TestDotAlphaAndTokenText(t *testing.T) {
	if got := dotAlpha(1, 0); got != 1 {
		t.Fatalf("reduced motion alpha = %v", got)
	}
	if got := dotAlpha(0, 0); math.Abs(float64(got)-0.25) > 0.001 {
		t.Fatalf("start alpha = %v", got)
	}
	if got := dotAlpha(0.4, 0); math.Abs(float64(got)-1) > 0.001 {
		t.Fatalf("peak alpha = %v", got)
	}
	if dotAlpha(0, 0) == dotAlpha(0, 0.16) {
		t.Fatal("staggered dots should not share an alpha")
	}
	if tokensText(84000) != "84k" || tokensText(12345) != "12.3k" || tokensText(200000) != "200k" || tokensText(1500000) != "1.5M" {
		t.Fatalf("tokensText = %q %q %q %q", tokensText(84000), tokensText(12345), tokensText(200000), tokensText(1500000))
	}
}

func TestQueueEditRestoresDraftAndAttachmentsToOriginSession(t *testing.T) {
	release := make(chan struct{})
	var mu sync.Mutex
	cancelled := false
	queuedText := "看看这个\nfiles[0]: /tmp/attach-20260101-abc-notes.txt\nimages[1]: /tmp/attach-20260101-abc-shot.png"
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "queue.list":
			mu.Lock()
			done := cancelled
			mu.Unlock()
			if args["taskId"] != "t1" || done {
				return map[string]any{"items": []map[string]any{}}, nil
			}
			return map[string]any{"items": []map[string]any{{"id": "q-1", "taskId": "t1", "tabId": "tab-1", "text": queuedText, "waits": "turn"}}}, nil
		case "queue.cancel":
			<-release
			mu.Lock()
			cancelled = true
			mu.Unlock()
			return map[string]any{"cancelled": true}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{
		{ID: "t1", Title: "One", RowStatus: &bridge.RowStatus{Kind: "running"}},
		{ID: "t2", Title: "Two"},
	})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return len(h.sc.queueSig.Peek()) == 1 })
	h.tt.Frame()
	if err := h.tt.Click(i18n.T("composer.queueEdit")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(fb.calls("queue.cancel")) == 1 })
	if got := fb.calls("queue.cancel")[0]["taskId"]; got != "t1" {
		t.Fatalf("queue.cancel taskId = %v", got)
	}
	app.Selected.Set("t2")
	h.tt.Frame()
	h.pump()
	close(release)
	h.waitFor(func() bool {
		return strings.Contains(h.drafts["t1"], "看看这个") && len(h.byTask["t1"]) == 2
	})
	if got := h.drafts["t1"]; got != "看看这个" {
		t.Fatalf("origin draft = %q", got)
	}
	if strings.Contains(h.drafts["t1"], "files[") || strings.Contains(h.drafts["t1"], "images[") {
		t.Fatalf("origin draft kept ref lines: %q", h.drafts["t1"])
	}
	if a := h.byTask["t1"]; a[0].Name != "notes.txt" || a[0].Kind != "file" || a[1].Name != "shot.png" || a[1].Kind != "image" {
		t.Fatalf("restored attachments = %+v", h.byTask["t1"])
	}
	if h.drafts["t2"] != "" || len(h.byTask["t2"]) != 0 {
		t.Fatalf("other session changed: draft=%q atts=%+v", h.drafts["t2"], h.byTask["t2"])
	}
	plain, atts := splitAttachments(queuedText)
	if plain != "看看这个" || len(atts) != 2 {
		t.Fatalf("splitAttachments = %q %+v", plain, atts)
	}
}

func TestContextRingAndPopover(t *testing.T) {
	meter := map[string]any{
		"percent": 42.0, "used": 84000.0, "window": 200000.0,
		"rows": []map[string]any{
			{"key": "system_tools", "tokens": 20000.0, "share": 10.0},
			{"key": "messages", "tokens": 64000.0, "share": 32.0},
			{"key": "free", "tokens": 116000.0},
		},
	}
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if op == "context.usage" {
			return map[string]any{"meter": meter}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Engine: &bridge.Engine{ID: "claude", Name: "Claude Code"}}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return h.sc.contextSig.Peek() != nil && len(fb.calls("context.usage")) >= 2 })
	h.tt.Frame()
	label := strings.ReplaceAll(i18n.T("composer.contextOpen"), "{percent}", "42")
	if _, ok := h.tt.Find(label); !ok {
		t.Fatalf("context chip missing: %q", h.tt.Texts())
	}
	probe := fb.calls("context.usage")
	last := probe[len(probe)-1]
	if last["probe"] != true || last["background"] != true {
		t.Fatalf("probe args = %+v", last)
	}
	if err := h.tt.Click(label); err != nil {
		t.Fatal(err)
	}
	h.tt.Frame()
	for _, want := range []string{"已用 42%", "84k / 200k", "系统工具", "消息", "剩余空间", "大小由 Claude Code 报告。"} {
		if !h.tt.HasText(want) {
			t.Fatalf("context popover missing %q: %q", want, h.tt.Texts())
		}
	}
}

func TestModeChipPicksAndTimesOut(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "live.subscribe":
			return map[string]any{"live": map[string]any{
				"engine": "claude", "working": true, "mode": "default",
				"modes":       []string{"default", "acceptEdits", "plan", "auto", "bypassPermissions"},
				"lockedModes": []string{"bypassPermissions"},
			}}, nil
		case "live.control":
			return map[string]any{}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Engine: &bridge.Engine{ID: "claude", Name: "Claude Code"}}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return h.sc.liveSig.Peek().Mode == "default" })
	toasts := make(chan string, 8)
	h.sc.onToast = func(msg, kind string) { toasts <- kind + ":" + msg }
	h.tt.Frame()
	ask := strings.ReplaceAll(i18n.T("composer.modeSwitch"), "{mode}", i18n.T("composer.mode.ask"))
	if _, ok := h.tt.Find(ask); !ok {
		t.Fatalf("mode chip missing: %q", h.tt.Texts())
	}
	if err := h.tt.Click(ask); err != nil {
		t.Fatal(err)
	}
	h.tt.Frame()
	if !h.tt.HasText(i18n.T("composer.modeHeading")) || !h.tt.HasText(i18n.T("composer.mode.auto")) {
		t.Fatalf("mode popover missing: %q", h.tt.Texts())
	}
	_ = h.tt.Click(i18n.T("composer.mode.bypass"))
	h.pump()
	if len(fb.calls("live.control")) != 0 {
		t.Fatal("locked mode sent live.control")
	}
	if err := h.tt.Click(i18n.T("composer.mode.auto")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(fb.calls("live.control")) == 1 })
	args := fb.calls("live.control")[0]
	if args["op"] != "mode" || args["mode"] != "auto" || args["taskId"] != "t1" || args["tabId"] != "tab-1" {
		t.Fatalf("live.control args = %+v", args)
	}
	h.tt.Frame()
	auto := strings.ReplaceAll(i18n.T("composer.modeSwitch"), "{mode}", i18n.T("composer.mode.auto"))
	if _, ok := h.tt.Find(auto); !ok {
		t.Fatalf("optimistic mode label missing: %q", h.tt.Texts())
	}
	h.posts <- func() {
		mode := "auto"
		h.sc.applyLive("t1", "tab-1", &wireLive{
			Engine: "claude", Working: true, Mode: &mode,
			Modes:       []string{"default", "acceptEdits", "plan", "auto", "bypassPermissions"},
			LockedModes: []string{"bypassPermissions"},
		}, 2)
	}
	h.waitFor(func() bool { return h.sc.modeWant.Peek() == "" && h.sc.liveSig.Peek().Mode == "auto" })
	h.sc.modeWait = 30 * time.Millisecond
	h.tt.Frame()
	if err := h.tt.Click(auto); err != nil {
		t.Fatal(err)
	}
	h.tt.Frame()
	if err := h.tt.Click(i18n.T("composer.mode.plan")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(fb.calls("live.control")) == 2 })
	got := h.waitToast(t, time.Second, toasts)
	want := "error:" + strings.ReplaceAll(i18n.T("composer.modeNoReply"), "{mode}", i18n.T("composer.mode.auto"))
	if got != want {
		t.Fatalf("mode timeout toast = %q want %q", got, want)
	}
	if h.sc.modeWant.Peek() != "" {
		t.Fatalf("mode want stuck at %q", h.sc.modeWant.Peek())
	}
}

func TestStopShowsStillWorkingAfterWait(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	running := []bridge.TaskRow{{ID: "t1", Title: "One", RowStatus: &bridge.RowStatus{Kind: "running"}}}
	app.Tasks.Set(running)
	app.Selected.Set("t1")
	h.tt.Frame()
	toasts := make(chan string, 4)
	h.sc.onToast = func(msg, kind string) { toasts <- kind + ":" + msg }
	h.sc.stopWait = 20 * time.Millisecond
	h.sc.stop(h.handle)
	if got := h.waitToast(t, time.Second, toasts); got != "error:"+i18n.T("composer.stillWorking") {
		t.Fatalf("stop toast = %q", got)
	}
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Activity: &bridge.Activity{State: "idle"}}})
	h.tt.Frame()
	h.sc.stop(h.handle)
	deadline := time.Now().Add(80 * time.Millisecond)
	for time.Now().Before(deadline) {
		h.pump()
		select {
		case got := <-toasts:
			t.Fatalf("idle session toasted: %q", got)
		default:
		}
		runtime.Gosched()
	}
}

type fakeVoice struct {
	wav     []byte
	peak    float32
	seconds float64
	err     error
	closed  bool
}

func (f *fakeVoice) Stop() ([]byte, float32, float64, error) {
	return f.wav, f.peak, f.seconds, f.err
}

func (f *fakeVoice) Close() {
	f.closed = true
}

func TestVoiceButtonHiddenUntilAvailableAndInsertsTranscript(t *testing.T) {
	var mu sync.Mutex
	available := false
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if op == "voice.status" {
			mu.Lock()
			a := available
			mu.Unlock()
			return map[string]any{"available": a}, nil
		}
		if op == "voice.transcribe" {
			return map[string]any{"text": "你好", "seconds": 1.0}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One"}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.sc.fetchVoiceStatus()
	h.waitFor(func() bool { return len(fb.calls("voice.status")) == 1 })
	h.tt.Frame()
	if _, ok := h.tt.Find(i18n.T("composer.voiceSay")); ok {
		t.Fatal("voice button shown while unavailable")
	}
	mu.Lock()
	available = true
	mu.Unlock()
	h.sc.fetchVoiceStatus()
	h.waitFor(func() bool { return h.sc.voiceSig.Peek().Available })
	h.tt.Frame()
	fakeWav := []byte{0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03}
	rec := &fakeVoice{wav: fakeWav, peak: 0.5, seconds: 1.2}
	h.sc.voiceStart = func() (voiceRecorder, error) { return rec, nil }
	h.handle.SetDraft("")
	h.tt.Frame()
	if err := h.tt.Click(i18n.T("composer.voiceSay")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return h.sc.voiceSig.Peek().Phase == "recording" && h.sc.voiceTake != nil })
	h.tt.Frame()
	stopLabel := strings.ReplaceAll(i18n.T("composer.voiceStop"), "{time}", voiceClock(h.sc.voiceSig.Peek().Seconds))
	if _, ok := h.tt.Find(stopLabel); !ok {
		t.Fatalf("recording label missing: %q", h.tt.Texts())
	}
	if err := h.tt.Click(stopLabel); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(fb.calls("voice.transcribe")) == 1 && h.sc.voiceSig.Peek().Phase == "" })
	h.waitFor(func() bool { return strings.Contains(h.draft.Peek(), "你好") })
	args := fb.calls("voice.transcribe")[0]
	if args["wav"] != hex.EncodeToString(fakeWav) || args["taskId"] != "t1" || args["tabId"] != "tab-1" {
		t.Fatalf("voice.transcribe args = %+v", args)
	}
	if !strings.Contains(h.draft.Peek(), "你好") {
		t.Fatalf("draft after dictation = %q", h.draft.Peek())
	}
}

func TestVoiceSilentAndErrorToasts(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if op == "voice.status" {
			return map[string]any{"available": true}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One"}})
	app.Selected.Set("t1")
	h.tt.Frame()
	toasts := make(chan string, 4)
	h.sc.onToast = func(msg, kind string) { toasts <- kind + ":" + msg }
	h.sc.voiceSig.Set(voiceInfo{Available: true})
	rec := &fakeVoice{wav: make([]byte, 44), peak: 0.001, seconds: 1}
	h.sc.voiceStart = func() (voiceRecorder, error) { return rec, nil }
	h.sc.startVoice(h.handle)
	h.waitFor(func() bool { return h.sc.voiceTake != nil })
	h.sc.stopVoice(h.handle)
	if got := h.waitToast(t, time.Second, toasts); got != "error:"+i18n.T("composer.voiceSilent") {
		t.Fatalf("silent toast = %q", got)
	}
	rec2 := &fakeVoice{err: errors.New("mic gone")}
	h.sc.voiceStart = func() (voiceRecorder, error) { return rec2, nil }
	h.sc.startVoice(h.handle)
	h.waitFor(func() bool { return h.sc.voiceTake != nil })
	h.sc.stopVoice(h.handle)
	if got := h.waitToast(t, time.Second, toasts); !strings.HasPrefix(got, "error:"+strings.ReplaceAll(i18n.T("composer.voiceFailed"), "{error}", "")) {
		t.Fatalf("failed toast = %q", got)
	}
}

func TestToastSitsBottomRightAboveComposer(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One"}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.sc.toast("已排队，这一轮结束后发出")
	h.tt.Frame()
	h.tt.Frame()
	toastRect, ok := h.tt.Find("已排队，这一轮结束后发出")
	if !ok {
		t.Fatalf("toast missing: %q", h.tt.Texts())
	}
	sendRect, ok := h.tt.Find(i18n.T("composer.send"))
	if !ok {
		t.Fatalf("send button missing: %q", h.tt.Texts())
	}
	right := toastRect.X + toastRect.W
	if math.Abs(float64(right)-float64(900-16)) > 2 {
		t.Fatalf("toast right edge = %.1f, want %d (rect %+v)", right, 900-16, toastRect)
	}
	if toastRect.Y+toastRect.H > sendRect.Y-8 {
		t.Fatalf("toast %+v overlaps composer send %+v", toastRect, sendRect)
	}
}

func TestQueueEditKeepsCurrentDraftWhenSwitched(t *testing.T) {
	release := make(chan struct{})
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		switch op {
		case "queue.list":
			if args["taskId"] == "t1" {
				return map[string]any{"items": []map[string]any{{"id": "q-1", "taskId": "t1", "tabId": "tab-1", "text": "排队的话", "waits": "turn"}}}, nil
			}
		case "queue.cancel":
			<-release
			return map[string]any{"cancelled": true}, nil
		}
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", RowStatus: &bridge.RowStatus{Kind: "running"}}, {ID: "t2", Title: "Two"}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.waitFor(func() bool { return len(h.sc.queueSig.Peek()) == 1 })
	h.tt.Frame()
	h.handle.SetDraft("草稿一")
	h.tt.Frame()
	if err := h.tt.Click(i18n.T("composer.queueEdit")); err != nil {
		t.Fatal(err)
	}
	h.waitFor(func() bool { return len(fb.calls("queue.cancel")) == 1 })
	app.Selected.Set("t2")
	h.tt.Frame()
	h.pump()
	h.handle.SetDraft("草稿二")
	close(release)
	h.waitFor(func() bool {
		return strings.Contains(h.drafts["t1"], "草稿一") && strings.Contains(h.drafts["t1"], "排队的话")
	})
	if got := h.drafts["t1"]; got != "草稿一\n排队的话" {
		t.Fatalf("origin draft = %q", got)
	}
	if h.drafts["t2"] != "草稿二" {
		t.Fatalf("current draft = %q", h.drafts["t2"])
	}
}

func TestStopIgnoresRepeatWhileStopping(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", RowStatus: &bridge.RowStatus{Kind: "running"}}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.sc.onToast = func(string, string) {}
	h.sc.stopWait = 40 * time.Millisecond
	h.sc.stop(h.handle)
	h.sc.stop(h.handle)
	h.waitFor(func() bool { return len(fb.calls("tab.interrupt")) >= 1 })
	if got := len(fb.calls("tab.interrupt")); got != 1 {
		t.Fatalf("interrupt calls = %d want 1", got)
	}
	h.waitFor(func() bool { return !h.sc.stopping.Peek() })
}

func TestLiveWorkingCountsAsRunning(t *testing.T) {
	fb := &fakeBridge{handler: func(op string, args map[string]any) (any, error) {
		if reply, ok := baseOps(op, args, nil); ok {
			return reply, nil
		}
		return map[string]any{}, nil
	}}
	h := newHarness(t, fb)
	app := h.app
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{{ID: "t1", Title: "One", Activity: &bridge.Activity{State: "idle"}}})
	app.Selected.Set("t1")
	h.tt.Frame()
	h.sc.liveSig.Set(liveInfo{Loaded: true, Present: true, Mode: "default", Working: true})
	if !turnRunning(app) {
		t.Fatal("live.working did not count as running")
	}
	h.sc.liveSig.Set(liveInfo{Loaded: true, Present: true, Mode: "default"})
	if turnRunning(app) {
		t.Fatal("idle live session reported as running")
	}
}
