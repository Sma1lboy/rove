package theme

import (
	"testing"

	"github.com/egoist/mygo/ui"
)

func TestTypeFollowsUIFontSize(t *testing.T) {
	pref := ui.NewSignal(14.0)
	sz := Type(pref.Get)
	check := func(want [5]float32) {
		t.Helper()
		got := [5]float32{sz.Meta(), sz.Body(), sz.Title(), sz.Display(), sz.Mono()}
		if got != want {
			t.Fatalf("sizes = %v, want %v", got, want)
		}
	}
	check([5]float32{13, 14, 15, 17, 13})
	pref.Set(13)
	check([5]float32{12, 13, 14, 16, 12})
	pref.Set(15)
	check([5]float32{14, 15, 16, 18, 14})
}
