package files

import (
	"strings"
	"testing"
)

func TestReversePatchBuildsOldSide(t *testing.T) {
	current := "package a\n\nfunc add(a, b int) int {\n\treturn a + b\n}\n"
	patch := "@@ -1,3 +1,4 @@\n package a\n \n-func add(a, b int) int {\n+func add(a, b int) int {\n+\t// guard\n@@ -1,0 +4,1 @@\n \treturn a + b\n"
	got := reversePatch(current, patch)
	if !strings.Contains(got, "func add(a, b int) int {") {
		t.Fatalf("old side missing: %q", got)
	}
}

func TestViewTrimsTrailingNewlineButEditKeepsIt(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.texts["a.go"] = "package a\nfunc x() {}\n"
	fb.revs["a.go"] = "r1"
	fb.rows = []diffFileRow{{Path: "a.go", Status: "M", Scope: "working"}}
	_, m := testModel(t, fb)
	s := m.session("t1")
	m.openFile(s, "a.go")
	c := s.content
	if c == nil || c.editor == nil {
		t.Fatalf("file not opened: %+v", c)
	}
	if got := c.editor.Buffer.String(); got != "package a\nfunc x() {}" {
		t.Fatalf("view buffer = %q", got)
	}
	m.setContentMode(s, c, modeEdit)
	if got := c.editor.Buffer.String(); got != "package a\nfunc x() {}\n" {
		t.Fatalf("edit buffer = %q", got)
	}
	m.setContentMode(s, c, modeSource)
	if got := c.editor.Buffer.String(); got != "package a\nfunc x() {}" {
		t.Fatalf("back to view buffer = %q", got)
	}
}

func TestDisplayViewText(t *testing.T) {
	if displayViewText("a\n", modeSource) != "a" {
		t.Fatal("view should hide the last newline line")
	}
	if displayViewText("a\n", modeEdit) != "a\n" {
		t.Fatal("edit keeps the real text")
	}
}
