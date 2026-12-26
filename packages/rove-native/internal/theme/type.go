package theme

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
