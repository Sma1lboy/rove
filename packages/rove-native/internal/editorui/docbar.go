package editorui

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/icons"
	"rove-native/internal/state"
)

// The document's paper and controls, rove-web's --doc-* tokens: fixed for
// light and dark, whatever the theme.
var (
	DocPaper     = s.LightDark(s.Hex("#ffffff"), s.Hex("#000000"))
	DocInk       = s.LightDark(s.Hex("#121212"), s.Hex("#ededed"))
	DocControl   = s.LightDark(s.Hex("#f0f0f0"), s.Hex("#303030"))
	DocEdge      = s.LightDark(s.Hex("#e2e2e2"), s.Hex("#3d3d3d"))
	DocRule      = s.LightDark(s.Hex("#dcdcdc"), s.Hex("#3b3b3b"))
	DocQuiet     = s.LightDark(s.Hex("#5f5f5f"), s.Hex("#a8a8a8"))
	DocInset     = s.LightDark(s.Hex("#f6f6f6"), s.Hex("#1c1c1c"))
	DocSelection = s.LightDark(s.Hex("#bcd4f2"), s.Hex("#2d4261"))
)

// The widths below which a bar folds, rove-web's @container/doc.
const (
	DocRoomy = 440
	DocFits  = 300
)

// DocTop is the bar over a document: pills from the left, the rest pushed right.
func DocTop(lead, trail func()) ui.Element {
	return ui.Row().Style(s.Width(s.Fill), s.Padding(6.5, 6.5, 6, 6.5), s.Gap(5.5), s.Align(s.Center), s.NoShrink(true)).
		Children(func() {
			if lead != nil {
				lead()
			}
			ui.Box().Style(s.Grow(1), s.MinWidth(0))
			if trail != nil {
				trail()
			}
		})
}

// Pill is one rounded group of tools.
func Pill(kids func()) ui.Element {
	return ui.Row().Style(
		s.Height(33), s.NoShrink(true), s.Align(s.Center), s.Radius(17),
		s.Background(DocControl), s.BorderWidth(1), s.BorderColor(DocEdge),
	).Children(kids)
}

// Tool is one button of a pill or a selection bar.
type Tool struct {
	Key     string
	Icon    string
	Label   func() string // tooltip and name for assistive technology
	Text    func() string // words beside the icon
	Menu    func(*ui.Menu)
	Click   func()
	On      func() bool
	Off     func() bool
	Chevron bool
	Small   bool // the selection bar's size
}

func DocTool(app *state.App, t Tool) ui.Element {
	sz := typeScale(app)
	height, width, icon, radius := float32(31), float32(31), float32(17), float32(16)
	if t.Small {
		height, width, icon, radius = 28, 29, 14, 6
	}
	b := ui.ButtonBase().Key(t.Key).Role(ui.RoleButton).Label(t.Label).Tooltip(t.Label)
	if t.Off != nil {
		b.Disabled(t.Off)
	}
	if t.Click != nil {
		b.OnClick(t.Click)
	}
	b.Style(
		s.Height(height), s.NoShrink(true), s.Radius(radius), s.Align(s.Center), s.Justify(s.Center),
		s.Background(s.Transparent), s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Hover(s.Background(s.Palette.SurfaceHover)),
		s.Disabled(s.Cursor(s.CursorDefault), s.Opacity(0.4)),
		s.Dynamic(func() s.Attr {
			if t.On != nil && t.On() {
				return s.Background(s.Palette.SurfacePressed)
			}
			return s.Attr{}
		}),
	)
	words := t.Text != nil
	switch {
	case words:
		b.Style(s.Padding(0, 11), s.Gap(7))
	case t.Chevron:
		b.Style(s.Width(width+19), s.Gap(5))
	default:
		b.Style(s.Width(width))
	}
	ink := func() s.Color { return DocInk }
	b.Children(func() {
		if t.Icon != "" {
			icons.Icon(t.Icon).Style(s.Width(icon), s.Height(icon), s.TextColor(ink))
		}
		if words {
			ui.Text(t.Text).Style(s.FontSize(sz.Meta), s.SingleLine(true), s.TextColor(ink))
		}
		if t.Chevron {
			icons.Icon("chevron-down").Style(s.Width(12), s.Height(12), s.TextColor(ink))
		}
	})
	if t.Menu != nil {
		b.PopoverMenuButton(t.Menu)
	}
	return b
}

// BarRule divides a selection bar.
func BarRule() {
	ui.Box().Style(s.Width(1), s.Height(17.5), s.Margin(0, 4), s.Background(DocRule), s.NoShrink(true))
}
