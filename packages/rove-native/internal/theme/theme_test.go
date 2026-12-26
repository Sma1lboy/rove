package theme

import (
	"encoding/json"
	"testing"

	"github.com/egoist/mygo/style"

	"rove-native/internal/bridge"
)

var claudeDark = map[string]string{
	"background":        "#141413",
	"backgroundPanel":   "#1A1917",
	"backgroundElement": "#2B2A27",
	"backgroundMenu":    "#33312E",
	"border":            "#3A3835",
	"borderActive":      "#75706A",
	"borderSubtle":      "#2B2A27",
	"text":              "#EAE7DF",
	"textMuted":         "#A9A39A",
	"diffLineNumber":    "#6B665F",
	"primary":           "#CC785C",
	"secondary":         "#D4967E",
	"accent":            "#CC785C",
	"error":             "#EC6F74",
	"warning":           "#E8C96B",
	"success":           "#9ACA86",
	"info":              "#61AAF2",
	"syntaxType":        "#9B87F5",
	"syntaxComment":     "#6B665F",
	"syntaxString":      "#9ACA86",
	"syntaxKeyword":     "#CC785C",
	"syntaxNumber":      "#D97757",
	"syntaxFunction":    "#61AAF2",
	"syntaxOperator":    "#D4967E",
	"diffAdded":         "#9ACA86",
	"diffRemoved":       "#EC6F74",
	"diffAddedBg":       "#1F2A1F",
	"diffRemovedBg":     "#2A1F1C",
}

var claudeLight = map[string]string{
	"background":        "#FAF9F5",
	"backgroundPanel":   "#F0EEE6",
	"backgroundElement": "#EAE7DF",
	"backgroundMenu":    "#E2DED4",
	"border":            "#D9D5CC",
	"borderActive":      "#8D877D",
	"borderSubtle":      "#EAE7DF",
	"text":              "#1A1917",
	"textMuted":         "#5E5953",
	"diffLineNumber":    "#8D877D",
	"primary":           "#B5532F",
	"secondary":         "#B85F3D",
	"accent":            "#CC785C",
	"error":             "#AD2F36",
	"warning":           "#8A6220",
	"success":           "#2E7C4C",
	"info":              "#1B6CC0",
	"syntaxType":        "#7B5BB6",
	"syntaxComment":     "#8D877D",
	"syntaxString":      "#2E7C4C",
	"syntaxKeyword":     "#B5532F",
	"syntaxNumber":      "#C96442",
	"syntaxFunction":    "#1B6CC0",
	"syntaxOperator":    "#B85F3D",
	"diffAdded":         "#2E7C4C",
	"diffRemoved":       "#AD2F36",
	"diffAddedBg":       "#E5EEDF",
	"diffRemovedBg":     "#F5DAD3",
}

func TestFromSlotsDerivesRovePalette(t *testing.T) {
	dark := FromSlots(true, "primary", claudeDark)
	if dark.Paper != style.Hex("#141413") || dark.Accent != style.Hex("#CC785C") || dark.Info != style.Hex("#61AAF2") {
		t.Fatalf("dark palette = %+v", dark)
	}
	if luminance(dark.Sidebar) >= luminance(dark.Paper) {
		t.Errorf("dark sidebar %v is not darker than paper %v", dark.Sidebar, dark.Paper)
	}
	if contrast(dark.Muted, dark.Paper) < 4.5 || contrast(dark.Subtle, dark.Paper) < 4.5 {
		t.Errorf("dark inks not AA: muted %.2f subtle %.2f", contrast(dark.Muted, dark.Paper), contrast(dark.Subtle, dark.Paper))
	}
	light := FromSlots(false, "primary", claudeLight)
	if light.Paper != style.Hex("#FAF9F5") || light.Dark {
		t.Fatalf("light palette = %+v", light)
	}
	if luminance(light.Sidebar) >= luminance(light.Paper) {
		t.Errorf("light sidebar %v is not darker than paper %v", light.Sidebar, light.Paper)
	}
	if contrast(light.Muted, light.Paper) < 4.5 || contrast(light.Subtle, light.Paper) < 4.5 {
		t.Errorf("light inks not AA: muted %.2f subtle %.2f", contrast(light.Muted, light.Paper), contrast(light.Subtle, light.Paper))
	}
	mt := MyGoTheme(dark)
	if mt.Background != dark.Paper || mt.Surface != dark.Inset || mt.Accent != dark.Accent || !mt.Dark {
		t.Errorf("mygo theme mismatch: %+v", mt)
	}
	if mt.Font != "system-ui, PingFang SC" {
		t.Errorf("mygo font = %q, want the system-ui/PingFang SC cascade", mt.Font)
	}
	md := MarkdownTheme(light, dark)
	if md.CodeColors == nil || md.CodeBlockBackground != style.Palette.Surface {
		t.Errorf("markdown theme = %+v", md)
	}
}

func TestPalettesFromReply(t *testing.T) {
	raw := func(v string) json.RawMessage {
		b, _ := json.Marshal(v)
		return b
	}
	reply := bridge.PrefsReply{
		Prefs: map[string]json.RawMessage{
			"themeLight":  raw("claude"),
			"themeDark":   raw("claude"),
			"focusAccent": raw("success"),
		},
		Themes: []bridge.ThemeEntry{{Name: "claude", Bundled: true, Dark: claudeDark, Light: claudeLight}},
	}
	pals := PalettesFrom(reply, reply.String("focusAccent"))
	if pals.Dark.Paper != style.Hex("#141413") || pals.Light.Paper != style.Hex("#FAF9F5") {
		t.Fatalf("palettes = %+v", pals)
	}
	fallback := PalettesFrom(bridge.PrefsReply{}, "")
	if !fallback.Light.Paper.IsSet() || !fallback.Dark.Paper.IsSet() {
		t.Fatalf("fallback palettes unset: %+v", fallback)
	}
}
