package main

import (
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
)

func TestInputWhileSwitchingChats(t *testing.T) {
	for _, tc := range []struct {
		name          string
		first, second time.Duration
		want          string
	}{
		{"slow click", 3500 * time.Millisecond, time.Second, "abcd"},
		{"page still answering", 15 * time.Second, 15 * time.Second, "abcd"},
		{"first reply too late", 20 * time.Second, time.Second, "cd"},
		{"last reply too late", time.Second, 21 * time.Second, ""},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var gate inputGate
			var c *ui.Context
			var box ui.Element
			old, next := ui.NewSignal(""), ui.NewSignal("")
			app := ui.NewTester(func() {
				c = ui.Current()
				gate.resetQueue(c)
				ui.TextInput(old).AutoFocus()
				box = ui.TextInput(next).Element
			}, 300, 100)
			t.Cleanup(app.Close)
			app.Frame()
			start := time.Now().Add(-tc.first - tc.second)
			gate.wait(start)
			gate.wait(start)
			app.Type("ab")
			gate.acknowledge(c, start.Add(tc.first))
			app.Type("cd")
			if old.Peek() != "" || next.Peek() != "" {
				t.Fatalf("before switch finished: old %q, next %q", old.Peek(), next.Peek())
			}
			box.Focus()
			gate.acknowledge(c, start.Add(tc.first+tc.second))
			app.Frame()
			app.Type("!")
			if old.Peek() != "" || next.Peek() != tc.want+"!" {
				t.Fatalf("after switch: old %q, next %q, want %q", old.Peek(), next.Peek(), tc.want+"!")
			}
		})
	}
}
