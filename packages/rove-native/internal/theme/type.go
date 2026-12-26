package theme

// UI_FONT_SIZE is rove-web's reference UI font size (settings/prefs-theme.ts).
const UI_FONT_SIZE = 13.0

// TypeScale is rove-web's shared type scale, bound to prefs.uiFontSize.
// Each field is a function so it can be passed to style.FontSize
// (s.FontSize(sz.Body)) or called for its current value (sz.Body()) inside
// a binding; changing the preference repaints without rebuilding the view.
type TypeScale struct {
	Meta    func() float32
	Body    func() float32
	Title   func() float32
	Display func() float32
	Mono    func() float32
}

// Type binds rove-web's --fs-meta, --fs-body, --fs-title and --fs-display
// sizes to the UI font size preference:
//
//	meta = 12 + shift, body = 13 + shift, title = 14 + shift,
//	display = 16 + shift, shift = uiFontSize - 13.
//
// Mono is the same as Meta, as rove-web's .mono, MD_CODE and MD_PRE all
// use --fs-meta. Build one per view and pass its fields to style.FontSize:
//
//	sz := theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
//	ui.Text("...").Style(s.FontSize(sz.Body), ...)
//
// The fields read uiFontSize when evaluated, so they must be read inside a
// binding (or passed to style.FontSize, which binds them).
func Type(uiFontSize func() float64) TypeScale {
	shift := func() float32 { return float32(uiFontSize() - UI_FONT_SIZE) }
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
