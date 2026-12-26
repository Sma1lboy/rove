package files

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestTreeIndexLazyOrderAndStates(t *testing.T) {
	idx := buildTreeIndex([]string{
		"src/app.ts",
		"src/util/helpers.ts",
		"README.md",
		"docs/guide.md",
		"z.txt",
	})
	var names []string
	for _, e := range idx[""] {
		names = append(names, e.name)
	}
	if got := strings.Join(names, ","); got != "docs,src,README.md,z.txt" {
		t.Fatalf("root entries = %q, want dirs first then files sorted", got)
	}
	var srcNames []string
	for _, e := range idx["src"] {
		srcNames = append(srcNames, e.name)
	}
	if got := strings.Join(srcNames, ","); got != "util,app.ts" {
		t.Fatalf("src entries = %q", got)
	}

	rows := flattenTree(idx, nil, nil)
	if len(rows) != 4 {
		t.Fatalf("collapsed rows = %d, want 4: %+v", len(rows), rows)
	}
	rows = flattenTree(idx, map[string]bool{"src": true}, nil)
	var paths []string
	for _, r := range rows {
		paths = append(paths, r.path)
	}
	if got := strings.Join(paths, ","); got != "docs,src,src/util,src/app.ts,README.md,z.txt" {
		t.Fatalf("expanded rows = %q", got)
	}
	rows = flattenTree(idx, map[string]bool{"src": true, "src/util": true}, nil)
	found := false
	for _, r := range rows {
		if r.path == "src/util/helpers.ts" && r.depth == 2 {
			found = true
		}
	}
	if !found {
		t.Fatalf("lazy child missing after expanding its folder: %+v", rows)
	}

	mod := 1
	states := treeStates([]diffFileRow{{Path: "src/app.ts", Status: "M", Scope: "working", Added: &mod}})
	if states["src/app.ts"] != stateModified || states["src/"] != stateModified || states["src/util/"] != stateNone {
		t.Fatalf("states = %+v", states)
	}
	states = treeStates([]diffFileRow{
		{Path: "src/app.ts", Status: "M", Scope: "branch"},
		{Path: "src/app.ts", Status: "D", Scope: "working"},
	})
	if states["src/app.ts"] != stateDeleted {
		t.Fatalf("working state should override branch, got %v", states["src/app.ts"])
	}
}

func TestChangedFilesScopes(t *testing.T) {
	five, two, one, zero := 5, 2, 1, 0
	rows := []diffFileRow{
		{Path: "A.md", Status: "M", Added: &five, Deleted: &two, Scope: "branch"},
		{Path: "B.txt", Status: "A", Added: &one, Deleted: &zero, Scope: "branch"},
		{Path: "C.go", Status: "?", Scope: "working"},
		{
			Path: "A.md", Status: "M", Added: &one, Deleted: &zero, Scope: "working",
			Committed: &diffFileChange{Status: "M", Added: &five, Deleted: &two},
		},
	}
	all := changedFiles(rows, scopeAll)
	if len(all) != 3 || all[0].path != "A.md" || all[0].added != 1 || all[1].path != "B.txt" || all[2].path != "C.go" {
		t.Fatalf("all = %+v", all)
	}
	working := changedFiles(rows, scopeWorking)
	if len(working) != 2 || working[0].path != "A.md" || working[1].path != "C.go" || working[1].state != stateUntracked {
		t.Fatalf("working = %+v", working)
	}
	committed := changedFiles(rows, scopeCommitted)
	if len(committed) != 2 || committed[0].path != "A.md" || committed[0].added != 5 || committed[1].path != "B.txt" {
		t.Fatalf("committed = %+v", committed)
	}
	if got := diffScopeArg(scopeAll, "main"); got != "task" {
		t.Fatalf("all scope = %q", got)
	}
	if got := diffScopeArg(scopeAll, ""); got != "task" {
		t.Fatalf("all without base scope = %q", got)
	}
	if diffScopeArg(scopeWorking, "main") != "working" || diffScopeArg(scopeCommitted, "main") != "branch" ||
		diffScopeArg(scopeTurn, "main") != "turn" {
		t.Fatal("scope mapping wrong")
	}
}

func TestKindAndNoteCopy(t *testing.T) {
	if kindOf("a/b/README.md") != kindMarkdown || kindOf("x.png") != kindImage || kindOf("x.svg") != kindSVG ||
		kindOf("main.go") != kindText || kindOf("x.avif") != kindImage {
		t.Fatal("kindOf mapping wrong")
	}
	if prettySize(512) != "512 B" || prettySize(2048) != "2.0 KB" {
		t.Fatalf("prettySize = %q %q", prettySize(512), prettySize(2048))
	}
	i18n.Set("en")
	defer i18n.Set("zh")
	if got := noteText(&diffNote{Kind: "rename", From: "old.go"}); got != "Renamed from old.go with no other change" {
		t.Fatalf("rename note = %q", got)
	}
	if got := noteText(&diffNote{Kind: "binary"}); got != "Binary file changed. Its content is not shown as text." {
		t.Fatalf("binary note = %q", got)
	}
}

type reqCall struct {
	op   string
	args map[string]any
}

type fakeBridge struct {
	files          []string
	key            string
	texts          map[string]string
	readOnly       map[string]string
	revs           map[string]string
	images         map[string][]byte
	versions       map[string]string
	rows           []diffFileRow
	rowsByTask     map[string][]diffFileRow
	base           string
	patches        map[string]string
	code           map[string]string
	notes          map[string]*diffNote
	comments       []diffComment
	commentN       int
	sendOver       *reviewSendReply
	saveN          int
	saveLocked     bool
	checks         prChecksReply
	logReply       prCheckLogReply
	docFn          func(task, scope string, args map[string]any) previewReply
	refs           diffRefsReply
	searchFiles    []searchFile
	searchEnd      *searchEnd
	searchProgress map[string]func(json.RawMessage)
	extra          map[string]any
	argLog         map[string]map[string]any
	diffFail       map[string]error
	diffArg        map[string]string
	forceWS        bool
	fail           map[string]error
	calls          []reqCall
}

func newFake() *fakeBridge {
	return &fakeBridge{
		key:            "k1",
		texts:          map[string]string{},
		readOnly:       map[string]string{},
		revs:           map[string]string{},
		images:         map[string][]byte{},
		versions:       map[string]string{},
		patches:        map[string]string{},
		code:           map[string]string{},
		notes:          map[string]*diffNote{},
		diffFail:       map[string]error{},
		diffArg:        map[string]string{},
		rowsByTask:     map[string][]diffFileRow{},
		searchProgress: map[string]func(json.RawMessage){},
		extra:          map[string]any{},
		argLog:         map[string]map[string]any{},
		fail:           map[string]error{},
	}
}

func (b *fakeBridge) count(op string) int {
	n := 0
	for _, c := range b.calls {
		if c.op == op {
			n++
		}
	}
	return n
}

func (b *fakeBridge) last(op string) reqCall {
	for i := len(b.calls) - 1; i >= 0; i-- {
		if b.calls[i].op == op {
			return b.calls[i]
		}
	}
	return reqCall{}
}

func argStr(args any, name string) string {
	m, _ := args.(map[string]any)
	v, _ := m[name].(string)
	return v
}

func argInt(args any, name string) int {
	m, _ := args.(map[string]any)
	switch v := m[name].(type) {
	case int:
		return v
	case int64:
		return int(v)
	}
	return 0
}

func argBool(args any, name string) bool {
	m, _ := args.(map[string]any)
	v, _ := m[name].(bool)
	return v
}

func (b *fakeBridge) lastArgs(op string) map[string]any {
	for i := len(b.calls) - 1; i >= 0; i-- {
		if b.calls[i].op == op {
			return b.calls[i].args
		}
	}
	return nil
}

func (b *fakeBridge) request(_ context.Context, op string, args any, out any) error {
	m, _ := args.(map[string]any)
	if m == nil {
		m = map[string]any{}
	}
	b.calls = append(b.calls, reqCall{op: op, args: m})
	if err := b.fail[op]; err != nil {
		return err
	}
	if v, ok := b.extra[op]; ok {
		raw, _ := json.Marshal(v)
		return json.Unmarshal(raw, out)
	}
	task := argStr(args, "taskId")
	_ = task
	switch op {
	case "files.list":
		r := out.(*filesListReply)
		known := argStr(args, "known")
		if known != "" && known == b.key && !argBool(args, "refresh") {
			r.Unchanged = true
			return nil
		}
		r.Files = append([]string(nil), b.files...)
		r.ReplyKey = b.key
		r.Root = "/tmp/wt"
	case "files.search":
		r := out.(*searchEnd)
		if b.searchEnd != nil {
			*r = *b.searchEnd
			return nil
		}
		for _, f := range b.searchFiles {
			r.Files++
			r.Matches += len(f.Hits) + f.More
		}
	case "files.find":
		r := out.(*findReply)
		q := strings.ToLower(argStr(args, "query"))
		for _, f := range b.files {
			if strings.Contains(strings.ToLower(f), q) {
				r.Hits = append(r.Hits, findHit{Path: f})
			}
		}
		r.Total = len(b.files)
	case "files.save":
		r := out.(*textWriteReply)
		p := argStr(args, "path")
		text := argStr(args, "text")
		rev := b.revs[p]
		if rev == "" {
			rev = "r1"
		}
		base := argStr(args, "base")
		if base != "" && base != rev || base == "" && b.texts[p] != "" {
			cf := fileTextFile{Text: b.texts[p], Rev: rev}
			buf, _ := json.Marshal(cf)
			r.Conflict = buf
			return nil
		}
		b.saveN++
		nrev := fmt.Sprintf("s%d", b.saveN)
		b.texts[p] = text
		b.revs[p] = nrev
		r.Rev = nrev
		r.Locked = b.saveLocked
	case "files.text":
		r := out.(*fileTextReply)
		p := argStr(args, "path")
		r.Path = p
		rev := b.revs[p]
		if rev == "" {
			rev = "r1"
		}
		if _, ok := b.texts[p]; !ok {
			if _, ok := b.readOnly[p]; !ok {
				r.File = json.RawMessage("null")
				return nil
			}
		}
		if known := argStr(args, "known"); known != "" && known == rev {
			r.File = json.RawMessage(`"unchanged"`)
			return nil
		}
		if ro, ok := b.readOnly[p]; ok {
			j, _ := json.Marshal(fileTextFile{Rev: rev, ReadOnly: ro})
			r.File = j
			return nil
		}
		j, _ := json.Marshal(fileTextFile{Text: b.texts[p], Rev: rev})
		r.File = j
	case "file.read":
		r := out.(*imageFileReply)
		p := argStr(args, "path")
		data, ok := b.images[p]
		if !ok {
			return &bridge.APIError{Code: "NOT_PREVIEWABLE", Message: "only markdown, HTML, SVG and images preview"}
		}
		r.Path = p
		r.Mime = "image/png"
		r.Size = int64(len(data))
		r.Version = b.versions[p]
		r.Base64 = base64.StdEncoding.EncodeToString(data)
	case "file.part":
		r := out.(*filePartReply)
		p := argStr(args, "path")
		data := b.images[p]
		offset := argInt(args, "offset")
		length := argInt(args, "length")
		if length <= 0 {
			length = 1
		}
		if offset > len(data) {
			offset = len(data)
		}
		end := offset + length
		if end > len(data) {
			end = len(data)
		}
		r.Path = p
		r.Size = int64(len(data))
		r.Offset = int64(offset)
		r.Version = b.versions[p]
		r.Base64 = base64.StdEncoding.EncodeToString(data[offset:end])
	case "diff.files":
		r := out.(*diffFilesReply)
		r.Base = b.base
		if rows, ok := b.rowsByTask[task]; ok {
			r.Files = append([]diffFileRow(nil), rows...)
			return nil
		}
		r.Files = append([]diffFileRow(nil), b.rows...)
	case "diff.refs":
		r := out.(*diffRefsReply)
		*r = b.refs
	case "pr.checks":
		r := out.(*prChecksReply)
		*r = b.checks
	case "pr.checkLog":
		r := out.(*prCheckLogReply)
		*r = b.logReply
	case "task.prompt":
		r := out.(*struct {
			Prompt string `json:"prompt"`
		})
		r.Prompt = "PROMPT:" + argStr(args, "kind")
	case "task.fixChecks":
		r := out.(*struct {
			Outcome string `json:"outcome"`
			Detail  string `json:"detail"`
		})
		r.Outcome = "sent"
	case "file.openExternal", "file.reveal":
		r := out.(*map[string]any)
		if r != nil {
			*r = map[string]any{}
		}
	case "file.openTerminal":
		r := out.(*map[string]any)
		if r != nil {
			*r = map[string]any{"tabId": "sh1"}
		}
	case "review.list":
		r := out.(*reviewListReply)
		r.Notes = append([]diffComment(nil), b.comments...)
		for _, n := range r.Notes {
			if n.SentAt == nil {
				r.Unsent++
			}
		}
	case "review.add":
		r := out.(*reviewNoteReply)
		b.commentN++
		n := diffComment{
			ID:        fmt.Sprintf("n%d", b.commentN),
			FilePath:  argStr(args, "filePath"),
			Line:      argInt(args, "line"),
			Body:      argStr(args, "body"),
			CreatedAt: 100 + int64(b.commentN),
		}
		if s := argInt(args, "startLine"); s > 0 {
			n.StartLine = s
		}
		b.comments = append(b.comments, n)
		r.Note = n
	case "review.edit":
		r := out.(*reviewNoteReply)
		id := argStr(args, "id")
		for i := range b.comments {
			if b.comments[i].ID == id {
				b.comments[i].Body = argStr(args, "body")
				r.Note = b.comments[i]
				return nil
			}
		}
		return &bridge.APIError{Code: "NOT_FOUND", Message: "no such note"}
	case "review.remove":
		r := out.(*reviewRemoveReply)
		id := argStr(args, "id")
		kept := b.comments[:0]
		for _, n := range b.comments {
			if n.ID == id {
				r.Removed = true
			} else {
				kept = append(kept, n)
			}
		}
		b.comments = kept
	case "review.send":
		r := out.(*reviewSendReply)
		if b.sendOver != nil {
			*r = *b.sendOver
			if !r.Delivered {
				return nil
			}
		}
		sent := 0
		for i := range b.comments {
			if b.comments[i].SentAt == nil {
				at := int64(500 + i)
				b.comments[i].SentAt = &at
				sent++
			}
		}
		if b.sendOver == nil {
			r.Sent, r.Delivered = sent, true
		}
	case "diff.file":
		r := out.(*previewReply)
		p := argStr(args, "path")
		scope := argStr(args, "scope")
		b.diffArg[p] = scope
		if err := b.diffFail[p]; err != nil {
			return err
		}
		if p == "." {
			if b.docFn != nil {
				*r = b.docFn(task, scope, m)
				return nil
			}
			if txt, ok := b.patches["."]; ok {
				r.Kind = "diff"
				r.Text = txt
				return nil
			}
			r.Kind = "empty"
			return nil
		}
		if n, ok := b.notes[p]; ok {
			r.Kind = "patch-note"
			r.Note = n
			return nil
		}
		if txt, ok := b.code[p]; ok {
			r.Kind = "code"
			r.Text = txt
			return nil
		}
		if txt, ok := b.patches[p]; ok {
			r.Kind = "diff"
			r.Text = txt
			return nil
		}
		if _, ok := b.images[p]; ok {
			r.Kind = "binary"
			r.Image = true
			return nil
		}
		r.Kind = "empty"
	}
	return nil
}

func testModel(t *testing.T, fb *fakeBridge) (*state.App, *Model) {
	t.Helper()
	i18n.Set("zh")
	app := state.New(bridge.Config{URL: "ws://127.0.0.1:1/ws"}, "")
	t.Cleanup(app.Close)
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Tasks.Set([]bridge.TaskRow{
		{ID: "t1", Label: "One", UpdatedAt: "1"},
		{ID: "t2", Label: "Two", UpdatedAt: "1"},
	})
	app.Selected.Set("t1")
	m := New(app)
	m.request = fb.request
	m.post = func(fn func()) { fn() }
	m.requestProgress = func(ctx context.Context, op string, args any, out any, progress func(json.RawMessage)) error {
		if op == "files.search" {
			fb.searchProgress[argStr(args, "query")] = progress
		}
		return fb.request(ctx, op, args, out)
	}
	m.runAsync = func(work func() error, done func(error)) {
		err := work()
		done(err)
	}
	modelsMu.Lock()
	models[app] = m
	modelsMu.Unlock()
	return app, m
}

func pngBytes(t *testing.T) []byte {
	t.Helper()
	img := image.NewRGBA(image.Rect(0, 0, 4, 3))
	img.Set(0, 0, color.RGBA{255, 0, 0, 255})
	var buf bytes.Buffer
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func sampleDiff(path string) string {
	return fmt.Sprintf("diff --git a/%s b/%s\n--- a/%s\n+++ b/%s\n@@ -1,2 +1,3 @@\n package main\n+// added line\n func main() {}\n", path, path, path, path)
}

func TestFilesPanelTreeSearchAndContent(t *testing.T) {
	fb := newFake()
	fb.files = []string{"README.md", "src/app.ts", "src/util/helpers.ts", "big.log", "blob.bin", "logo.png", "empty.txt"}
	fb.rows = []diffFileRow{{Path: "src/app.ts", Status: "M", Scope: "working"}}
	fb.texts["src/app.ts"] = "package main\n\nfunc main() {}\n"
	fb.texts["README.md"] = "# Title\n\nHello **world**\n"
	fb.texts["empty.txt"] = ""
	fb.readOnly["big.log"] = "too-large"
	fb.readOnly["blob.bin"] = "binary"
	fb.images["logo.png"] = pngBytes(t)
	fb.versions["logo.png"] = "v1"
	app, m := testModel(t, fb)

	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 380, 700)
	if !tt.HasText("README.md") || !tt.HasText("src") {
		t.Fatalf("tree root missing: %q", tt.Texts())
	}
	if tt.HasText("app.ts") {
		t.Fatalf("collapsed folder leaked children: %q", tt.Texts())
	}
	if err := tt.Click("src/"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("app.ts") || !tt.HasText("util") {
		t.Fatalf("expanded folder missing children: %q", tt.Texts())
	}
	if err := tt.Click("src/app.ts"); err != nil {
		t.Fatal(err)
	}
	s := m.session("t1")
	if s.opened != "src/app.ts" || s.content == nil || s.content.kind != contentText || s.content.editor == nil {
		t.Fatalf("content not loaded: %+v", s.content)
	}
	if got := s.content.editor.Buffer.String(); got != fb.texts["src/app.ts"] {
		t.Fatalf("editor text = %q", got)
	}
	if !tt.HasText("src/app.ts") || !tt.HasText("返回") {
		t.Fatalf("content header missing: %q", tt.Texts())
	}
	if err := tt.Click("返回"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("app.ts") {
		t.Fatalf("tree did not return with folder open: %q", tt.Texts())
	}

	// Content search shows file and hit rows, and opens the file at the hit.
	fb.searchFiles = []searchFile{{
		Path: "README.md",
		Hits: []searchHit{{Line: 1, Text: "# README", Ranges: [][2]int{{2, 8}}}},
	}}
	if err := tt.Focus("搜索文件内容"); err != nil {
		t.Fatal(err)
	}
	tt.Type("README")
	tt.Advance(200 * time.Millisecond)
	if fn := fb.searchProgress["README"]; fn != nil {
		fn(json.RawMessage(`"[{\"path\":\"README.md\",\"hits\":[{\"line\":1,\"text\":\"README\",\"ranges\":[[0,6]]}]}]"`))
	}
	tt.Frame()
	if !tt.HasText("README.md") || !tt.HasText("1 行匹配 在 1 个文件中") {
		t.Fatalf("search result missing: %q", tt.Texts())
	}
	if err := tt.Click("README.md:1"); err != nil {
		t.Fatal(err)
	}
	if s.revealLine != 0 {
		t.Fatalf("hit line not applied: %d", s.revealLine)
	}
	if s.query.Peek() != "" {
		t.Fatalf("query not cleared on open: %q", s.query.Peek())
	}
	if s.content == nil || s.content.kind != contentMarkdown {
		t.Fatalf("markdown content = %+v", s.content)
	}
	if err := tt.Click("返回"); err != nil {
		t.Fatal(err)
	}

	// Image, binary, too-large and empty hints.
	for _, c := range []struct {
		path string
		want contentKind
		hint hintKind
	}{
		{"logo.png", contentImage, hintNone},
		{"blob.bin", contentHint, hintBinary},
		{"big.log", contentHint, hintTooLarge},
		{"empty.txt", contentText, hintNone},
	} {
		m.openFile(s, c.path)
		tt.Frame()
		if s.content == nil || s.content.kind != c.want || s.content.hint != c.hint {
			t.Errorf("%s content = %+v, want kind %v hint %v", c.path, s.content, c.want, c.hint)
		}
		if c.path == "logo.png" && s.content != nil && s.content.img == nil {
			t.Errorf("image did not decode")
		}
		if c.path == "blob.bin" && !tt.HasText("二进制文件——不以文本显示") {
			t.Errorf("binary hint not shown: %q", tt.Texts())
		}
		if c.path == "big.log" && !tt.HasText("内容太大，这里不显示") {
			t.Errorf("too-large hint not shown: %q", tt.Texts())
		}
		if err := tt.Click("返回"); err != nil {
			t.Fatal(err)
		}
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
	if w := tt.OwnedWrites(); len(w) > 0 {
		t.Errorf("writes in view or effect: %v", w)
	}
}

func TestFilesPanelErrorsAndRetry(t *testing.T) {
	fb := newFake()
	fb.files = []string{"a.go"}
	fb.rows = nil
	fb.fail["files.list"] = &bridge.APIError{Code: "BOOM", Message: "list failed"}
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 380, 700)
	if !tt.HasText("没能读取：list failed") {
		t.Fatalf("load error not visible: %q", tt.Texts())
	}
	delete(fb.fail, "files.list")
	if err := tt.Click("重试"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("a.go") {
		t.Fatalf("retry did not load tree: %q", tt.Texts())
	}

	fb.fail["files.search"] = errors.New("find failed")
	if err := tt.Focus("搜索文件内容"); err != nil {
		t.Fatal(err)
	}
	tt.Type("go")
	tt.Advance(200 * time.Millisecond)
	if !tt.HasText("没能读取：find failed") {
		t.Fatalf("search error not visible: %q", tt.Texts())
	}
	delete(fb.fail, "files.search")
	if err := tt.Click("重试"); err != nil {
		t.Fatal(err)
	}
	tt.Advance(200 * time.Millisecond)
	if tt.HasText("没能读取：find failed") || !tt.HasText("没有匹配的内容。") {
		t.Fatalf("search retry did not settle: %q", tt.Texts())
	}
	if err := tt.Click("清空搜索"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()

	// Content failure keeps a visible message and retries.
	fb.fail["files.text"] = errors.New("read failed")
	if err := tt.Click("a.go"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("没能读取：read failed") {
		t.Fatalf("content error not visible: %q", tt.Texts())
	}
	delete(fb.fail, "files.text")
	fb.texts["a.go"] = "package a\n"
	if err := tt.Click("重试"); err != nil {
		t.Fatal(err)
	}
	s := m.session("t1")
	if s.content == nil || s.content.kind != contentText || s.content.errMsg != "" {
		t.Fatalf("content retry failed: %+v", s.content)
	}
}

func TestContentAndTreeRefresh(t *testing.T) {
	fb := newFake()
	fb.files = []string{"pkg/a.go", "pkg/b.go"}
	fb.texts["pkg/a.go"] = "package a\n\nconst v = 1\n"
	fb.revs["pkg/a.go"] = "r1"
	fb.rows = []diffFileRow{{Path: "pkg/a.go", Status: "M", Scope: "working"}}
	fb.patches["pkg/a.go"] = sampleDiff("pkg/a.go")
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 380, 700)
	s := m.session("t1")
	if err := tt.Click("pkg/"); err != nil {
		t.Fatal(err)
	}
	if err := tt.Click("pkg/a.go"); err != nil {
		t.Fatal(err)
	}
	if s.content == nil || s.content.kind != contentText {
		t.Fatalf("content = %+v", s.content)
	}
	// Poll with no disk change asks with known rev and keeps the buffer.
	tt.Advance(3200 * time.Millisecond)
	lastText := fb.last("files.text")
	if lastText.args["known"] != "r1" {
		t.Fatalf("poll did not send known rev: %+v", lastText.args)
	}
	// A changed file is re-read and updates the open editor in place.
	fb.texts["pkg/a.go"] = "package a\n\nconst v = 2\n"
	fb.revs["pkg/a.go"] = "r2"
	fb.files = append(fb.files, "pkg/c.go")
	fb.key = "k2"
	tt.Advance(3200 * time.Millisecond)
	if got := s.content.editor.Buffer.String(); got != "package a\n\nconst v = 2\n" {
		t.Fatalf("editor not refreshed: %q", got)
	}
	if err := tt.Click("返回"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("c.go") {
		t.Fatalf("tree did not pick up new file: %q", tt.Texts())
	}
	if !s.expanded["pkg"] {
		t.Fatal("refresh collapsed expanded folder")
	}
	if s.treeSel != "pkg/a.go" {
		t.Fatalf("selection lost: %q", s.treeSel)
	}
}

func TestFilesPanelVirtualizesLargeRepositories(t *testing.T) {
	fb := newFake()
	files := make([]string, 0, 5000)
	for i := range 5000 {
		files = append(files, fmt.Sprintf("dir%02d/file%04d.go", i%10, i))
	}
	fb.files = files
	fb.rows = []diffFileRow{{Path: "dir00/file0000.go", Status: "M", Scope: "working"}}
	fb.patches["dir00/file0000.go"] = sampleDiff("dir00/file0000.go")
	app, m := testModel(t, fb)
	tt := ui.NewTester(func() { view(app, m, panelFiles) }, 380, 700)
	if made := tt.Stats().Made; made > 500 {
		t.Errorf("first frame made %d nodes for %d files, want virtualized", made, len(files))
	}
	if !tt.HasText("dir00") || !tt.HasText("dir09") {
		t.Fatalf("root folders missing: %q", tt.Texts())
	}
	if err := tt.Click("dir00/"); err != nil {
		t.Fatal(err)
	}
	tt.Frame()
	if !tt.HasText("file0000.go") {
		t.Fatalf("expanded folder children missing: %q", tt.Texts())
	}
}

func TestContentSearchProgressIsolatesRequestsAndStaleResults(t *testing.T) {
	fb := newFake()
	fb.searchEnd = &searchEnd{Matches: 1, Files: 1}
	_, m := testModel(t, fb)
	s1 := m.session("t1")
	s2 := m.session("t2")
	s1.query.Set("one")
	s2.query.Set("two")
	m.queryChanged(s1, "one")
	m.queryChanged(s2, "two")
	batch := func(path string) json.RawMessage {
		return json.RawMessage(`"[{\"path\":\"` + path + `\",\"hits\":[{\"line\":1,\"text\":\"x\",\"ranges\":[[0,1]]}]}]"`)
	}
	fb.searchProgress["one"](batch("one.go"))
	if len(s1.contentHits) != 1 || s1.contentHits[0].Path != "one.go" || len(s2.contentHits) != 0 {
		t.Fatalf("one batch crossed: s1=%+v s2=%+v", s1.contentHits, s2.contentHits)
	}
	fb.searchProgress["two"](batch("two.go"))
	if len(s2.contentHits) != 1 || s2.contentHits[0].Path != "two.go" || len(s1.contentHits) != 1 {
		t.Fatalf("two batch crossed: s1=%+v s2=%+v", s1.contentHits, s2.contentHits)
	}
	oldOne := fb.searchProgress["one"]
	m.queryChanged(s1, "three")
	oldOne(batch("stale.go"))
	if len(s1.contentHits) != 0 {
		t.Fatalf("stale batch arrived: %+v", s1.contentHits)
	}
	fb.searchProgress["three"](batch("three.go"))
	if len(s1.contentHits) != 1 || s1.contentHits[0].Path != "three.go" {
		t.Fatalf("fresh batch missing: %+v", s1.contentHits)
	}
	if len(s2.contentHits) != 1 || s2.contentHits[0].Path != "two.go" {
		t.Fatalf("other session changed: %+v", s2.contentHits)
	}
}
