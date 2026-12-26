package theme

import (
	"testing"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

func TestJetBrainsMonoRegistered(t *testing.T) {
	if err := RegisterFonts(); err != nil {
		t.Fatal(err)
	}
	for _, weight := range []int{400, 500, 600, 700} {
		layout := ui.ShapeText("iiiiiiiiii", style.Of(
			style.Font(JetBrainsMonoFamily),
			style.FontSize(15),
			style.FontWeight(style.Weight(weight)),
		), 0)
		if layout.Width != 90 {
			t.Errorf("weight %d: 10 cells at 15px = %v, want 90", weight, layout.Width)
		}
	}
	cyrillic := ui.ShapeText("Привет", style.Of(style.Font(JetBrainsMonoFamily), style.FontSize(15)), 0)
	if cyrillic.Width != 54 {
		t.Errorf("cyrillic 6 cells = %v, want 54", cyrillic.Width)
	}
	for _, weight := range []int{400, 500, 600, 700} {
		layout := ui.ShapeText("你好你好你好你好你好", style.Of(
			style.Font(MonoFont),
			style.FontSize(15),
			style.FontWeight(style.Weight(weight)),
		), 0)
		if layout.Width != 180 {
			t.Errorf("weight %d: 10 CJK cells at 15px = %v, want 180", weight, layout.Width)
		}
	}
	latin := ui.ShapeText("aaaaaaaaaa", style.Of(style.Font(MonoFont), style.FontSize(15)), 0)
	cjk := ui.ShapeText("中中中中中中中中中中", style.Of(style.Font(MonoFont), style.FontSize(15)), 0)
	if latin.Width != 90 || cjk.Width != 2*latin.Width {
		t.Errorf("CJK mono ratio = %v/%v, want 2", cjk.Width, latin.Width)
	}
}
