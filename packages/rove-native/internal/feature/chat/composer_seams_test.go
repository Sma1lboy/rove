package chat

import (
	"testing"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func TestComposerSlotsKeyHookAndAttachments(t *testing.T) {
	app := testApp()
	app.Conn.Set(state.Conn{Status: state.Open})
	app.Selected.Set("t1")
	m := New(app)
	m.taskID = "t1"
	m.applyRead(historyOf(textMessage("user", 0, "hi")))

	opened := ui.NewSignal(false)
	reg := &feature.Registry{}
	reg.AddComposerKeyHook(feature.ComposerKeyHook{
		ID: "slash",
		Handle: func(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
			if k.Typed == "/" && h.Draft() == "/" {
				h.SetDraft("")
				opened.Set(true)
				return true
			}
			return false
		},
	})
	reg.AddComposerControl(feature.ComposerControl{
		ID: "button",
		View: func(app *state.App, h feature.ComposerHandle) {
			ui.Button("命令按钮").OnClick(func() { opened.Set(!opened.Peek()) })
		},
	})
	reg.AddComposerArea(feature.ComposerArea{
		ID: "attachments",
		View: func(app *state.App, h feature.ComposerHandle) {
			ui.Show(func() bool { return len(h.Attachments()) > 0 }, func() {
				ui.Text("ATTACHED")
				ui.For(h.Attachments, func(a feature.Attachment) string { return a.Path }, func(a feature.Attachment) {
					ui.Text(a.Name)
				})
			}, func() {})
		},
	})
	m.registry = reg

	tt := ui.NewTester(func() { view(app, m, false) }, 800, 500)
	if err := tt.Focus(i18n.T("chat.placeholder")); err != nil {
		t.Fatal(err)
	}
	tt.Type("/")
	if !opened.Peek() || m.Draft.Peek() != "" {
		t.Fatalf("slash hook: opened=%v draft=%q", opened.Peek(), m.Draft.Peek())
	}
	if err := tt.Click("命令按钮"); err != nil {
		t.Fatal(err)
	}
	if opened.Peek() {
		t.Fatal("composer control click did not run")
	}
	m.AddAttachment(feature.Attachment{Name: "notes.txt", Path: "/tmp/notes.txt"})
	tt.Frame()
	if !tt.HasText("ATTACHED") || !tt.HasText("notes.txt") {
		t.Fatalf("attachment area missing: %q", tt.Texts())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("untracked reads: %v", u)
	}
}
