package files

import (
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
)

func insertAtTop(c *fileContent, text string) {
	c.editor.SetSelections(editor.Selection{Anchor: 0, Head: 0})
	c.editor.Insert(text)
}

func TestFileEditAutosaveConflictAndDraftRecovery(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.texts["a.go"] = "package a\n"
	fb.revs["a.go"] = "r1"
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 440, 780)
	s := m.session("t1")
	if err := tt.Click("a.go"); err != nil {
		t.Fatalf("open file: %v", err)
	}
	c := s.content
	if c == nil || c.kind != contentText || c.editor == nil || c.mode != modeSource || !c.editor.ReadOnly {
		t.Fatalf("initial content = %+v", c)
	}
	if !tt.HasText("查看") || !tt.HasText("编辑") {
		t.Fatalf("mode pills missing: %q", tt.Texts())
	}

	// Edit makes the buffer writable and autosaves after a short pause.
	if err := tt.Click("编辑"); err != nil {
		t.Fatalf("edit pill: %v", err)
	}
	if c.mode != modeEdit || c.editor.ReadOnly {
		t.Fatalf("mode=%d readonly=%v", c.mode, c.editor.ReadOnly)
	}
	insertAtTop(c, "// draft\n")
	tt.Frame()
	if !c.dirty || !tt.HasText("正在保存…") {
		t.Fatalf("dirty=%v texts=%q", c.dirty, tt.Texts())
	}
	tt.Advance(900 * time.Millisecond)
	tt.Frame()
	if fb.saveN != 1 || !strings.HasPrefix(fb.texts["a.go"], "// draft") {
		t.Fatalf("autosave did not write: saves=%d text=%q", fb.saveN, fb.texts["a.go"])
	}
	if sv := fb.last("files.save"); sv.args["base"] != "r1" || sv.args["path"] != "a.go" {
		t.Fatalf("save args = %+v", sv.args)
	}
	if !tt.HasText("已保存") || c.dirty {
		t.Fatalf("after autosave dirty=%v texts=%q", c.dirty, tt.Texts())
	}

	// Saving before the autosave pause writes at once (Cmd+S calls this).
	insertAtTop(c, "// second\n")
	tt.Advance(100 * time.Millisecond)
	m.saveContent(s, c)
	tt.Frame()
	if fb.saveN != 2 || !strings.HasPrefix(fb.texts["a.go"], "// second") {
		t.Fatalf("immediate save did not write: saves=%d text=%q", fb.saveN, fb.texts["a.go"])
	}

	// Clicking the read pill stops the timer; re-entering edit resumes the draft.
	insertAtTop(c, "// kept\n")
	tt.Frame()
	tt.Click("查看")
	tt.Advance(1200 * time.Millisecond)
	if fb.saveN != 2 || c.mode != modeSource {
		t.Fatalf("leaving edit saved or failed to switch: saves=%d mode=%d", fb.saveN, c.mode)
	}
	tt.Click("编辑")
	tt.Advance(900 * time.Millisecond)
	if fb.saveN != 3 || !strings.HasPrefix(fb.texts["a.go"], "// kept") {
		t.Fatalf("resume edit did not save: saves=%d text=%q", fb.saveN, fb.texts["a.go"])
	}

	// Closing with unsaved text keeps it; opening again restores it and saves.
	insertAtTop(c, "// reopen\n")
	tt.Frame()
	tt.Click("返回")
	tt.Advance(1200 * time.Millisecond)
	if fb.saveN != 3 {
		t.Fatalf("closing saved the draft: saves=%d", fb.saveN)
	}
	if err := tt.Click("a.go"); err != nil {
		t.Fatalf("reopen: %v", err)
	}
	c = s.content
	if c == nil || !strings.HasPrefix(c.editor.Buffer.String(), "// reopen") || c.mode != modeEdit {
		t.Fatalf("draft not restored on reopen: %+v text=%q", c, func() string {
			if c != nil && c.editor != nil {
				return c.editor.Buffer.String()
			}
			return ""
		}())
	}
	tt.Advance(900 * time.Millisecond)
	if fb.saveN != 4 || !strings.HasPrefix(fb.texts["a.go"], "// reopen") {
		t.Fatalf("restored draft did not save: saves=%d text=%q", fb.saveN, fb.texts["a.go"])
	}

	// A disk change while editing raises the conflict bar and never overwrites
	// either side.
	insertAtTop(c, "// mine\n")
	if !c.dirty || !c.editor.Buffer.Modified() {
		t.Fatalf("insert did not dirty: dirty=%v mod=%v ro=%v lex=%q", c.dirty, c.editor.Buffer.Modified(), c.editor.ReadOnly, c.editor.Buffer.String())
	}
	tt.Frame()
	fb.texts["a.go"] = "package a\n// theirs\n"
	fb.revs["a.go"] = "rX"
	tt.Advance(900 * time.Millisecond)
	tt.Frame()
	if c.conflict == nil || c.conflict.disk == nil || c.conflict.disk.Text != "package a\n// theirs\n" {
		t.Fatalf("conflict = %+v", c.conflict)
	}
	if !strings.HasPrefix(c.editor.Buffer.String(), "// mine") || fb.texts["a.go"] != "package a\n// theirs\n" {
		t.Fatalf("conflict changed text: editor=%q disk=%q", c.editor.Buffer.String(), fb.texts["a.go"])
	}
	for _, want := range []string{"你编辑的时候，磁盘上的文件被改过了。", "从磁盘重新载入", "覆盖", "保留我的修改"} {
		if !tt.HasText(want) {
			t.Fatalf("conflict bar missing %q: %q", want, tt.Texts())
		}
	}

	// Keep my edits: next edit replaces the disk version.
	tt.Click("保留我的修改")
	tt.Frame()
	if c.conflict != nil || !c.held || !tt.HasText("还没保存。下次编辑会替换磁盘上的版本。") {
		t.Fatalf("keep state conflict=%v held=%v texts=%q", c.conflict, c.held, tt.Texts())
	}
	insertAtTop(c, "// mine2\n")
	tt.Advance(900 * time.Millisecond)
	tt.Frame()
	if c.conflict != nil || c.held || !strings.HasPrefix(fb.texts["a.go"], "// mine2") {
		t.Fatalf("keep overwrite failed: conflict=%v held=%v disk=%q", c.conflict, c.held, fb.texts["a.go"])
	}

	// Reload takes the disk text.
	insertAtTop(c, "// mine3\n")
	fb.texts["a.go"] = "package a\n// theirs2\n"
	fb.revs["a.go"] = "rY"
	tt.Advance(900 * time.Millisecond)
	if c.conflict == nil {
		t.Fatalf("second conflict missing")
	}
	tt.Click("从磁盘重新载入")
	tt.Frame()
	if c.conflict != nil || c.editor.Buffer.String() != "package a\n// theirs2\n" || c.dirty {
		t.Fatalf("reload failed: %+v text=%q", c.conflict, c.editor.Buffer.String())
	}
	if !tt.HasText("已保存") {
		t.Fatalf("reload note: %q", tt.Texts())
	}

	// Overwrite writes my text over the newer disk version.
	insertAtTop(c, "// over\n")
	fb.texts["a.go"] = "package a\n// theirs3\n"
	fb.revs["a.go"] = "rZ"
	tt.Advance(900 * time.Millisecond)
	if c.conflict == nil {
		t.Fatalf("third conflict missing")
	}
	tt.Click("覆盖")
	tt.Frame()
	if c.conflict != nil || !strings.HasPrefix(fb.texts["a.go"], "// over") {
		t.Fatalf("overwrite failed: conflict=%v disk=%q", c.conflict, fb.texts["a.go"])
	}

	// A failed save keeps the text and retries; clearing the cause saves it.
	fb.fail["files.save"] = errors.New("disk full")
	insertAtTop(c, "// fail\n")
	tt.Advance(900 * time.Millisecond)
	tt.Frame()
	if !strings.HasPrefix(c.editor.Buffer.String(), "// fail") || !tt.HasText("没保存成功，正在重试：disk full") {
		t.Fatalf("save error state: text=%q texts=%q", c.editor.Buffer.String(), tt.Texts())
	}
	delete(fb.fail, "files.save")
	tt.Advance(3200 * time.Millisecond)
	tt.Frame()
	if c.saveErr != "" || !strings.HasPrefix(fb.texts["a.go"], "// fail") || !tt.HasText("已保存") {
		t.Fatalf("retry failed: err=%q disk=%q texts=%q", c.saveErr, fb.texts["a.go"], tt.Texts())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestMarkdownPreviewSourceAndEditModes(t *testing.T) {
	fb := newFake()
	fb.files = []string{"README.md"}
	fb.texts["README.md"] = "# Hi\n\nbody\n"
	fb.revs["README.md"] = "r1"
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 440, 780)
	s := m.session("t1")
	if err := tt.Click("README.md"); err != nil {
		t.Fatalf("open markdown: %v", err)
	}
	c := s.content
	if c == nil || c.kind != contentMarkdown || c.mode != modePreview {
		t.Fatalf("markdown content = %+v", c)
	}
	if !tt.HasText("预览") || !tt.HasText("源码") || !tt.HasText("编辑") {
		t.Fatalf("markdown pills missing: %q", tt.Texts())
	}
	tt.Click("源码")
	tt.Frame()
	if c.mode != modeSource || c.editor == nil || !c.editor.ReadOnly {
		t.Fatalf("source mode = %d editor=%v", c.mode, c.editor)
	}
	if got := c.editor.Buffer.String(); got != "# Hi\n\nbody\n" {
		t.Fatalf("source text = %q", got)
	}
	tt.Click("编辑")
	insertAtTop(c, "more\n")
	tt.Advance(900 * time.Millisecond)
	tt.Frame()
	if fb.saveN != 1 || !strings.HasPrefix(fb.texts["README.md"], "more\n") {
		t.Fatalf("markdown save: saves=%d text=%q", fb.saveN, fb.texts["README.md"])
	}
	tt.Click("预览")
	tt.Frame()
	if c.mode != modePreview {
		t.Fatalf("preview mode = %d", c.mode)
	}
	tt.Click("编辑")
	insertAtTop(c, "tail\n")
	tt.Advance(900 * time.Millisecond)
	if fb.saveN != 2 || !strings.HasPrefix(fb.texts["README.md"], "tail\n") {
		t.Fatalf("markdown second save: saves=%d text=%q", fb.saveN, fb.texts["README.md"])
	}
}
