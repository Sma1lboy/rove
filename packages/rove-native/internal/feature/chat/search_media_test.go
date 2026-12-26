package chat

import (
	"bytes"
	"context"
	"encoding/base64"
	"image"
	"image/color"
	"image/png"
	"strings"
	"testing"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

func TestChatSearchFindsMatchingMessages(t *testing.T) {
	i18n.Set("zh")
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.Select("t1")
	blockSubscribe(t, m, nil)
	m.applyRead(historyOf(
		blockMsg("user", 0, "", bridge.RawBlock{Type: "text", Text: "alpha needle here"}),
		blockMsg("assistant", 1, "", bridge.RawBlock{Type: "text", Text: "beta unrelated"}),
	))
	ss := searchFor(m)
	ss.open.Set(true)
	ss.query.Set("needle")
	tt := ui.NewTester(func() {
		registerSearchShortcuts(app, m)
		ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
			chatSearchBar(app, m)
			ui.Show(func() bool { return searchActive(m) }, func() {
				chatSearchResults(app, m)
			}, func() {
				thread(app, m)
			})
		})
	}, 900, 700)
	tt.Frame()
	if !tt.HasText("alpha needle here") || !tt.HasText("1 条匹配") {
		t.Fatalf("search results missing: %q", tt.Texts())
	}
	if tt.HasText("beta unrelated") {
		t.Fatalf("non-matching entry shown during search: %q", tt.Texts())
	}
	if err := tt.Click(i18n.T("chat.searchClose")); err != nil {
		t.Fatalf("close search: %v", err)
	}
	tt.Frame()
	if ss.open.Peek() {
		t.Fatal("search stayed open after close")
	}
}

func TestMessageImagesAndAttachmentsPreview(t *testing.T) {
	i18n.Set("zh")
	var buf bytes.Buffer
	img := image.NewRGBA(image.Rect(0, 0, 2, 2))
	img.Set(0, 0, color.RGBA{R: 255, A: 255})
	if err := png.Encode(&buf, img); err != nil {
		t.Fatal(err)
	}
	encoded := base64.StdEncoding.EncodeToString(buf.Bytes())
	app := testApp()
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	posts := make(chan func(), 8)
	m.post = func(fn func()) { posts <- fn }
	m.request = func(ctx context.Context, op string, args any, out any) error {
		if op == "attachment.get" {
			if r, ok := out.(*mediaReply); ok {
				r.Base64 = encoded
			}
			return nil
		}
		return nil
	}
	m.applyRead(historyOf(blockMsg("user", 0, "",
		bridge.RawBlock{Type: "text", Text: "look"},
		bridge.RawBlock{Type: "image", Path: "/tmp/.rove/attachments/attach-1-pic.png"},
		bridge.RawBlock{Type: "text", Text: "files[0]: /tmp/notes.txt"},
	)))
	entries := m.Entries.Peek()
	if len(entries) != 1 || entries[0].Text.Peek() != "look" {
		t.Fatalf("clean text = %+v", entries)
	}
	if len(entries[0].Attachments) != 2 {
		t.Fatalf("attachments = %+v", entries[0].Attachments)
	}
	tt := ui.NewTester(func() { view(app, m, false) }, 900, 700)
	tt.Frame()
	deadline := time.After(2 * time.Second)
	sig := mediaSignal(m, "t1", "/tmp/.rove/attachments/attach-1-pic.png")
	for sig.Peek() == nil {
		select {
		case fn := <-posts:
			fn()
		case <-deadline:
			t.Fatal("image preview did not load")
		}
	}
	if sig.Peek().src == nil {
		t.Fatalf("image preview failed: %+v", sig.Peek())
	}
	tt.Frame()
	if strings.Contains(strings.Join(tt.Texts(), "|"), "images[0]") || strings.Contains(strings.Join(tt.Texts(), "|"), "files[0]") {
		t.Fatalf("attachment refs leaked into text: %q", tt.Texts())
	}
	if !tt.HasText("notes.txt") {
		t.Fatalf("file attachment preview missing: %q", tt.Texts())
	}
	if _, ok := tt.Find("attach-1-pic.png"); !ok {
		t.Fatalf("image attachment label missing: %q", tt.Texts())
	}
}
