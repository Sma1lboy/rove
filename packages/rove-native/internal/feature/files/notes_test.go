package files

import (
	"errors"
	"strings"
	"testing"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
)

func annotationKeys(st *editor.DiffState) []string {
	out := make([]string, 0, len(st.Annotations))
	for _, a := range st.Annotations {
		if k, ok := a.Key.(string); ok {
			out = append(out, k)
		}
	}
	return out
}

func newChangesTester(t *testing.T, fb *fakeBridge) (*Model, *ui.Tester, *session) {
	t.Helper()
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelChanges) }, 460, 820)
	s := m.session("t1")
	return m, tt, s
}

func TestNotesSelectComposeEditDropAndFailures(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.base = "main"
	one := 1
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Added: &one, Scope: "working"}}
	fb.docFn = func(_, _ string, _ map[string]any) previewReply {
		return previewReply{Kind: "diff", Text: sampleDiff("a.go")}
	}
	m, tt, s := newChangesTester(t, fb)
	st := m.blockDiffState(s, s.doc.byPath["a.go"], editor.DiffUnified)

	// Selecting lines 1-2 on the new side yields a single-line pick at file
	// line 2 and puts the Comment action on the state.
	st.LineSelection = true
	st.OnLineSelection(editor.DiffLineRange{Side: editor.DiffNew, Start: 1, End: 2})
	if s.pick == nil || s.pick.startLine != 2 || s.pick.endLine != 2 {
		t.Fatalf("pick = %+v", s.pick)
	}
	if len(st.LineActions) != 1 || st.LineActions[0].Line != 1 {
		t.Fatalf("line actions = %+v", st.LineActions)
	}
	// A multi-line range keeps startLine.
	st.OnLineSelection(editor.DiffLineRange{Side: editor.DiffNew, Start: 1, End: 3})
	if s.pick == nil || s.pick.startLine != 2 || s.pick.endLine != 3 {
		t.Fatalf("range pick = %+v", s.pick)
	}
	st.OnLineSelection(editor.DiffLineRange{})
	if s.pick != nil || len(st.LineActions) != 0 {
		t.Fatalf("cleared pick = %+v actions=%+v", s.pick, st.LineActions)
	}

	// The gutter + on line 2 opens the composer there.
	m.gutterComment(s, "a.go", editor.DiffLineRange{Side: editor.DiffNew, Start: 1, End: 2})
	tt.Frame()
	if got := annotationKeys(st); len(got) != 1 || !strings.HasPrefix(got[0], "draft|") {
		t.Fatalf("annotations after open = %q", got)
	}
	if !tt.HasText("a.go:2") || !tt.HasText("添加批注") {
		t.Fatalf("composer not shown: %q", tt.Texts())
	}
	if err := tt.Focus("批注 a.go:2"); err != nil {
		t.Fatalf("focus composer: %v", err)
	}
	tt.Type("please rename")
	tt.Frame()

	// A failing add keeps the draft and its typed text, and shows the error.
	fb.fail["review.add"] = errors.New("add exploded")
	if err := tt.Click("添加批注"); err != nil {
		t.Fatalf("click add: %v", err)
	}
	tt.Frame()
	if len(m.draftsFor("t1")) != 1 || len(s.notes) != 0 || !tt.HasText("add exploded") {
		t.Fatalf("failed add lost draft: drafts=%d notes=%d texts=%q", len(m.draftsFor("t1")), len(s.notes), tt.Texts())
	}
	if d := m.draftsFor("t1")[0]; strings.TrimSpace(d.body.Peek()) != "please rename" {
		t.Fatalf("draft text = %q", d.body.Peek())
	}
	delete(fb.fail, "review.add")

	if err := tt.Click("添加批注"); err != nil {
		t.Fatalf("click add again: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 1 || len(m.draftsFor("t1")) != 0 || s.notes[0].Body != "please rename" || s.notes[0].Line != 2 || s.notes[0].StartLine != 0 {
		t.Fatalf("notes after add = %+v drafts=%d", s.notes, len(m.draftsFor("t1")))
	}
	if add := fb.last("review.add"); add.args["filePath"] != "a.go" || add.args["line"] != 2 {
		t.Fatalf("add args = %+v", add.args)
	}
	if got := annotationKeys(st); len(got) != 1 || got[0] != "note|n1" {
		t.Fatalf("annotations after add = %q", got)
	}
	// Edit opens the composer in place of the note; saving calls edit.
	m.editNote(s, s.notes[0])
	tt.Frame()
	if !tt.HasText("保存批注") || !tt.HasText("编辑批注 a.go:2") {
		t.Fatalf("edit composer missing: %q", tt.Texts())
	}
	if got := annotationKeys(st); len(got) != 1 || !strings.HasPrefix(got[0], "draft|") {
		t.Fatalf("editing should replace the note card inline: %q", got)
	}
	m.draftsFor("t1")[0].body.Set("please rename it")
	tt.Frame()
	if err := tt.Click("保存批注"); err != nil {
		t.Fatalf("click save: %v", err)
	}
	tt.Frame()
	if s.notes[0].Body != "please rename it" || fb.last("review.edit").args["id"] != "n1" {
		t.Fatalf("edit result note=%+v args=%+v", s.notes[0], fb.last("review.edit").args)
	}

	// NOT_FOUND on edit falls back to add and drops the stale local note.
	m.editNote(s, s.notes[0])
	tt.Frame()
	m.draftsFor("t1")[0].body.Set("fallback body")
	fb.comments = nil
	if err := tt.Click("保存批注"); err != nil {
		t.Fatalf("click save fallback: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 1 || s.notes[0].Body != "fallback body" || s.notes[0].ID == "n1" {
		t.Fatalf("fallback notes = %+v", s.notes)
	}

	// Escape keeps a touched draft in the tray; untouched new drafts drop.
	m.gutterComment(s, "a.go", editor.DiffLineRange{Side: editor.DiffNew, Start: 0, End: 1})
	tt.Frame()
	if err := tt.Focus("批注 a.go:1"); err != nil {
		t.Fatal(err)
	}
	tt.Type("half written")
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if len(m.draftsFor("t1")) != 1 || !tt.HasText("1 条批注 · 1 条没写完") {
		t.Fatalf("escape dropped a touched draft: drafts=%d texts=%q", len(m.draftsFor("t1")), tt.Texts())
	}
	if err := tt.Click("1 条批注 · 1 条没写完"); err != nil {
		t.Fatalf("open tray: %v", err)
	}
	if !tt.HasText("a.go:1") {
		t.Fatalf("tray missing draft row: %q", tt.Texts())
	}
	if err := tt.Click("删除批注 a.go:1"); err != nil {
		t.Fatalf("drop draft from tray: %v", err)
	}
	tt.Frame()
	if len(m.draftsFor("t1")) != 0 {
		t.Fatalf("draft not dropped: %d", len(m.draftsFor("t1")))
	}
	// Untouched composer Escape drops it.
	m.gutterComment(s, "a.go", editor.DiffLineRange{Side: editor.DiffNew, Start: 0, End: 1})
	tt.Frame()
	if err := tt.Focus("批注 a.go:1"); err != nil {
		t.Fatal(err)
	}
	tt.Key(0, ui.KeyEscape)
	tt.Frame()
	if len(m.draftsFor("t1")) != 0 {
		t.Fatalf("untouched draft kept: %d", len(m.draftsFor("t1")))
	}

	// Dropping a note calls remove and clears its annotation.
	if err := tt.Click("删除批注 a.go:2"); err != nil {
		t.Fatalf("drop note: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 0 || len(annotationKeys(st)) != 0 || fb.last("review.remove").args["id"] == nil {
		t.Fatalf("drop note failed: notes=%+v anns=%q", s.notes, annotationKeys(st))
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestNotesSendFailureKeepsNotesAndRecovery(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.base = "main"
	one := 1
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Added: &one, Scope: "working"}}
	fb.docFn = func(_, _ string, _ map[string]any) previewReply {
		return previewReply{Kind: "diff", Text: sampleDiff("a.go")}
	}
	fb.commentN = 2
	fb.comments = []diffComment{
		{ID: "n1", FilePath: "a.go", Line: 2, Body: "first", CreatedAt: 1},
		{ID: "n2", FilePath: "a.go", StartLine: 2, Line: 3, Body: "second", CreatedAt: 2},
	}
	m, tt, s := newChangesTester(t, fb)
	tt.Frame()
	st := m.blockDiffState(s, s.doc.byPath["a.go"], editor.DiffUnified)
	if len(s.notes) != 2 || len(annotationKeys(st)) != 2 || !tt.HasText("2 条批注") {
		t.Fatalf("notes not loaded inline: notes=%d anns=%q texts=%q", len(s.notes), annotationKeys(st), tt.Texts())
	}
	if err := tt.Click("2 条批注"); err != nil {
		t.Fatalf("open tray: %v", err)
	}
	if !tt.HasText("a.go:2") || !tt.HasText("a.go:2-3") || !tt.HasText("发送 2 条") {
		t.Fatalf("tray rows missing: %q", tt.Texts())
	}

	// Rejected delivery keeps every note unsent and says why.
	fb.sendOver = &reviewSendReply{Sent: 0, Delivered: false, Reason: "engine busy"}
	if err := tt.Click("发送 2 条"); err != nil {
		t.Fatalf("send: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 2 || s.notes[0].SentAt != nil || s.notes[1].SentAt != nil {
		t.Fatalf("rejected send changed notes: %+v", s.notes)
	}
	if !tt.HasText("批注没有发出：engine busy") || !tt.HasText("发送 2 条") {
		t.Fatalf("rejected send notice missing: %q", tt.Texts())
	}

	// A thrown error keeps notes and shows the error.
	fb.sendOver = nil
	fb.fail["review.send"] = errors.New("send broke")
	if err := tt.Click("发送 2 条"); err != nil {
		t.Fatalf("send again: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 2 || s.notes[0].SentAt != nil || !tt.HasText("send broke") {
		t.Fatalf("errored send: notes=%+v texts=%q", s.notes, tt.Texts())
	}
	delete(fb.fail, "review.send")

	if err := tt.Click("发送 2 条"); err != nil {
		t.Fatalf("send success: %v", err)
	}
	tt.Frame()
	if s.notes[0].SentAt == nil || s.notes[1].SentAt == nil {
		t.Fatalf("sent notes lack sentAt: %+v", s.notes)
	}
	if !tt.HasText("已把 2 条批注发给引擎") || !tt.HasText("已发送 2 条") {
		t.Fatalf("send success state: %q", tt.Texts())
	}
	for _, text := range tt.Texts() {
		if text == "发送 2 条" || text == "发送中…" {
			t.Fatalf("send button still shown after success: %q", tt.Texts())
		}
	}
	if !tt.HasText("已送达") {
		t.Fatalf("sent chip missing: %q", tt.Texts())
	}
	if err := tt.Click("清空已发送"); err != nil {
		t.Fatalf("clear sent: %v", err)
	}
	tt.Frame()
	if len(s.notes) != 0 || len(annotationKeys(st)) != 0 {
		t.Fatalf("clear sent left notes: %+v", s.notes)
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}
