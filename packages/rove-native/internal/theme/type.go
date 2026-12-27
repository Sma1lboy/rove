package theme

import (
	"strings"

	"github.com/egoist/mygo/ui"
)

const UIFontSize = 13.0

const (
	SansFont            = ".SF NS, system-ui, .PingFang SC"
	JetBrainsMonoFamily = "JetBrains Mono"
	MapleMonoFamily     = "Maple Mono"
	MonoFont            = JetBrainsMonoFamily + ", " + MapleMonoFamily + ", Menlo, monospace"
	BodyLineHeight      = 1.4
)

type TypeScale struct {
	Meta    func() float32
	Body    func() float32
	Title   func() float32
	Display func() float32
	Mono    func() float32
}

func Type(uiFontSize func() float64) TypeScale {
	shift := func() float32 { return float32(uiFontSize() - UIFontSize) }
	size := func(base float32) func() float32 {
		return func() float32 { return base + shift() }
	}
	meta := size(12)
	return TypeScale{
		Meta:    meta,
		Body:    size(13),
		Title:   size(14),
		Display: size(16),
		Mono:    meta,
	}
}

var (
	monoFont = ui.NewSignal(MonoFont)
	sansFont = ui.NewSignal(SansFont)
)

// Mono and Sans are the fonts in use: the person's, else the theme's, ahead of the built-in ones.
func Mono() string { return monoFont.Get() }

func Sans() string { return sansFont.Get() }

func SetFonts(mono, sans, themeMono string) {
	if fontList(mono) == "" {
		mono = themeMono
	}
	monoFont.Set(fontStack(mono, MonoFont))
	sansFont.Set(fontStack(sans, SansFont))
}

func fontList(family string) string {
	var names []string
	for _, part := range strings.Split(family, ",") {
		if name := strings.TrimSpace(strings.Trim(strings.TrimSpace(part), `"'`)); name != "" {
			names = append(names, name)
		}
	}
	return strings.Join(names, ", ")
}

func fontStack(family, fallback string) string {
	if head := fontList(family); head != "" {
		return head + ", " + fallback
	}
	return fallback
}
