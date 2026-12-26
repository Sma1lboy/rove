package files

import (
	"testing"

	"github.com/egoist/mygo/ui"
)

func TestGutterRowsCarryBothLineNumbers(t *testing.T) {
	b := parseDocBlock("diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -2,3 +2,4 @@\n ctx\n-old\n+new\n+extra\n tail\n")
	if len(b.gutter) != 5 {
		t.Fatalf("gutter rows = %d: %+v", len(b.gutter), b.gutter)
	}
	want := []gutterRow{
		{kind: ' ', oldLine: 2, newLine: 2, oldIdx: 0, newIdx: 0},
		{kind: '-', oldLine: 3, newLine: 0, oldIdx: 1, newIdx: -1},
		{kind: '+', oldLine: 0, newLine: 3, oldIdx: -1, newIdx: 1},
		{kind: '+', oldLine: 0, newLine: 4, oldIdx: -1, newIdx: 2},
		{kind: ' ', oldLine: 4, newLine: 5, oldIdx: 2, newIdx: 3},
	}
	for i, w := range want {
		g := b.gutter[i]
		if g.kind != w.kind || g.oldLine != w.oldLine || g.newLine != w.newLine || g.oldIdx != w.oldIdx || g.newIdx != w.newIdx {
			t.Errorf("row %d = %+v, want %+v", i, g, w)
		}
	}
	m := &Model{}
	shift, colW := m.gutterShift(b)
	if shift <= 2*colW || colW <= 0 {
		t.Fatalf("metrics shift=%v colW=%v", shift, colW)
	}
}

func TestTreeKeyboardNavigationAndLocate(t *testing.T) {
	fb := newFake()
	fb.files = []string{"README.md", "src/app.ts"}
	fb.texts["src/app.ts"] = "package main\n"
	fb.revs["src/app.ts"] = "r1"
	fb.rows = []diffFileRow{{Path: "src/app.ts", Status: "M", Scope: "working"}}
	_, m := testModel(t, fb)
	s := m.session("t1")
	m.ensureTree(s)
	rows := flattenTree(s.index, s.expanded, s.fileStates)
	if len(rows) < 2 || rows[0].path != "src" {
		t.Fatalf("rows = %+v", rows)
	}
	s.treeSel = rows[0].path
	m.treeKey(s, ui.KeyEvent{Key: ui.KeyRight}, nil, nil)
	if !s.expanded[rows[0].path] {
		t.Fatalf("right did not expand %q", rows[0].path)
	}
	rows = flattenTree(s.index, s.expanded, s.fileStates)
	m.treeKey(s, ui.KeyEvent{Key: ui.KeyDown}, nil, nil)
	if s.treeSel != "src/app.ts" {
		t.Fatalf("down selected %q rows=%+v", s.treeSel, rows)
	}
	m.treeKey(s, ui.KeyEvent{Key: ui.KeyEnter}, nil, nil)
	if s.opened != "src/app.ts" {
		t.Fatalf("enter opened %q", s.opened)
	}
	m.treeKey(s, ui.KeyEvent{Key: ui.KeyH}, nil, nil)
	if s.treeSel != "src" {
		t.Fatalf("left did not select parent: %q", s.treeSel)
	}
	m.treeKey(s, ui.KeyEvent{Key: ui.KeyR}, nil, nil)
	if fb.calls[len(fb.calls)-1].op != "files.list" {
		// refresh issues files.list (after maybe diff.files)
		found := false
		for _, c := range fb.calls[len(fb.calls)-3:] {
			if c.op == "files.list" {
				found = true
			}
		}
		if !found {
			t.Fatalf("r did not refresh: %+v", fb.calls[len(fb.calls)-3:])
		}
	}
}

func TestMediaKinds(t *testing.T) {
	for _, p := range []string{"a.mp4", "clip.MOV", "x.m4v"} {
		if kindOf(p) != kindVideo {
			t.Errorf("%s kind = %v, want video", p, kindOf(p))
		}
	}
	if kindOf("song.mp3") != kindAudio || kindOf("a.pdf") != kindPDF {
		t.Errorf("audio/pdf kinds wrong: %v %v", kindOf("song.mp3"), kindOf("a.pdf"))
	}
}
