package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

// IconButtonProps describes a round, clear icon button. Key and Label are
// required, OnClick unless a menu opens from the button, and Icon unless
// IconName or SVG is set.
type IconButtonProps struct {
	Key      string
	Icon     string
	IconName func() string // an icon that changes
	SVG      *ui.SVG       // an icon outside internal/icons
	Label    func() string // accessible name and tooltip
	OnClick  func()
	Active   func() bool
	Disabled func() bool
	Dot      func() bool    // unread dot in the corner
	Menu     func(*ui.Menu) // a click opens this menu instead of OnClick
	OnScrim  bool           // white on a dark disc, over a picture or a scrim
	// KeepFocus leaves the focus where it was on a press, as beside a page or editor.
	KeepFocus bool
	// Content replaces the icon with a drawing in the button's colour.
	Content  func(color func() s.Color)
	Size     float32 // 28 when zero
	IconSize float32 // 16 when zero
}

func IconButton(app *state.App, p IconButtonProps) ui.Element {
	if p.Size == 0 {
		p.Size = 28
	}
	if p.IconSize == 0 {
		p.IconSize = 16
	}
	hovered := ui.NewSignal(false)
	active := func() bool { return p.Active != nil && p.Active() }
	off := func() bool { return p.Disabled != nil && p.Disabled() }
	el := ui.Box().Style(
		s.Width(p.Size), s.Height(p.Size), s.Radius(999), s.NoShrink(true),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Opacity(func() float32 {
			if off() {
				return 0.35
			}
			return 1
		}),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			if p.OnScrim {
				if hovered.Get() && !off() {
					return s.RGBA(255, 255, 255, 0.22)
				}
				return s.RGBA(10, 10, 9, 0.45)
			}
			if active() {
				return pal.AccentSoft
			}
			if hovered.Get() && !off() {
				return pal.Hover
			}
			return s.Transparent
		}),
	).Key(p.Key).Role(ui.RoleButton).Label(p.Label).Tooltip(p.Label).Focusable().OnHover(hovered.Set)
	if p.Menu != nil {
		el.PopoverMenuButton(p.Menu, ui.PopoverMenuButtonOptions{Placement: ui.Placement{Align: s.End}})
	} else if p.OnClick != nil {
		el.OnClick(func() {
			if !off() {
				p.OnClick()
			}
		}).OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
				return false
			}
			if !off() {
				p.OnClick()
			}
			return true
		})
	}
	if p.Disabled != nil {
		el.Disabled(p.Disabled)
	}
	if p.KeepFocus {
		el.KeepFocus()
	}
	color := func() s.Color {
		pal := app.Palette.Get()
		if p.OnScrim {
			return s.RGB(255, 255, 255)
		}
		if active() {
			return pal.Accent.Mix(pal.Ink, 0.15)
		}
		if hovered.Get() && !off() {
			return pal.Ink
		}
		return pal.Subtle
	}
	el.Children(func() {
		size := []s.Attr{s.Width(p.IconSize), s.Height(p.IconSize), s.TextColor(color)}
		switch {
		case p.Content != nil:
			p.Content(color)
		case p.SVG != nil:
			ui.Icon(p.SVG).Style(size...)
		case p.IconName != nil:
			ui.Dynamic(func() { icons.Icon(p.IconName()).Style(size...) })
		default:
			icons.Icon(p.Icon).Style(size...)
		}
		if p.Dot != nil {
			ui.Show(p.Dot, func() {
				ui.Box().Style(
					s.Position(s.Absolute), s.Top(3), s.Right(3),
					s.Width(6), s.Height(6), s.Radius(3), s.NoShrink(true),
					s.Background(func() s.Color { return app.Palette.Get().Accent }),
				)
			}, func() {})
		}
	})
	return el
}

// CloseButton is the IconButton that dismisses a dialog or panel.
func CloseButton(app *state.App, key string, onClick func()) ui.Element {
	return IconButton(app, IconButtonProps{Key: key, Icon: "close", Label: func() string { return i18n.T("kit.close") }, OnClick: onClick})
}

// Tone is a Button's colour role.
type Tone int

const (
	Neutral Tone = iota
	Primary
	Danger
	DangerQuiet // outlined, red text
	Quiet       // no fill or border, muted text
)

// PrimaryIf marks the chosen one of a row of buttons.
func PrimaryIf(on bool) Tone {
	if on {
		return Primary
	}
	return Neutral
}

// ButtonProps describes a text button. Key, Label and OnClick are required.
type ButtonProps struct {
	Key      string
	Label    func() string
	Tone     Tone
	ToneFunc func() Tone // a tone that changes; wins over Tone
	Tooltip  func() string
	Icon     string        // before the label
	IconName func() string // Icon, when it changes
	Pill     bool
	Height   float32 // 28 when zero
	Disabled func() bool
	Chosen   func() bool // drawn as Primary while true
	OnClick  func()
	// KeepFocus is IconButtonProps.KeepFocus.
	KeepFocus bool
}

func Button(app *state.App, p ButtonProps) ui.Element {
	sz := Type(app)
	if p.Height == 0 {
		p.Height = 28
	}
	tone := func() Tone {
		if p.ToneFunc != nil {
			return p.ToneFunc()
		}
		if p.Chosen != nil && p.Chosen() {
			return Primary
		}
		return p.Tone
	}
	ink := func() s.Color {
		pal := app.Palette.Get()
		switch tone() {
		case Neutral:
			return pal.Ink
		case DangerQuiet:
			return pal.Error
		case Quiet:
			return pal.Muted
		}
		return pal.Paper
	}
	off := func() bool { return p.Disabled != nil && p.Disabled() }
	radius := float32(8)
	if p.Pill {
		radius = 999
	}
	hovered := ui.NewSignal(false)
	el := ui.Box().Style(
		s.Height(p.Height), s.Padding(0, 12+(p.Height-28)/2), s.Radius(radius), s.NoShrink(true),
		s.Gap(4), s.Direction(s.Horizontal),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer), s.BorderWidth(1),
		s.Opacity(func() float32 {
			if off() {
				return 0.5
			}
			return 1
		}),
		s.Background(func() s.Color {
			pal := app.Palette.Get()
			hot := hovered.Get() && !off()
			t := tone()
			switch {
			case t == Primary && hot:
				return pal.Accent.Mix(pal.Ink, 0.12)
			case t == Primary:
				return pal.Accent
			case t == Danger && hot:
				return pal.Error.Mix(pal.Ink, 0.12)
			case t == Danger:
				return pal.Error
			case hot:
				return pal.Hover
			case p.Tone == Quiet:
				return s.Transparent
			}
			return pal.Inset
		}),
		s.BorderColor(func() s.Color {
			if t := tone(); t == Neutral || t == DangerQuiet {
				return app.Palette.Get().Line
			}
			return s.Transparent
		}),
	).Key(p.Key).Role(ui.RoleButton).Label(p.Label).Focusable().OnHover(hovered.Set).
		OnClick(func() {
			if !off() {
				p.OnClick()
			}
		}).
		OnKey(func(ev ui.KeyEvent) bool {
			// An Enter still held from the step before must not press the button that takes its place.
			if ev.Repeat && ev.Key == ui.KeyEnter {
				return true
			}
			if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
				return false
			}
			if !off() {
				p.OnClick()
			}
			return true
		})
	if p.Disabled != nil {
		el.Disabled(p.Disabled)
	}
	if p.Tooltip != nil {
		el.Tooltip(p.Tooltip)
	}
	if p.KeepFocus {
		el.KeepFocus()
	}
	el.Children(func() {
		icon := []s.Attr{s.Width(14), s.Height(14), s.TextColor(ink)}
		switch {
		case p.IconName != nil:
			ui.Dynamic(func() {
				if name := p.IconName(); name != "" {
					icons.Icon(name).Style(icon...)
				}
			})
		case p.Icon != "":
			icons.Icon(p.Icon).Style(icon...)
		}
		ui.Text(p.Label).Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.TextColor(ink))
	})
	return el
}

// Link is an inline text action, in the accent colour unless color says other.
func Link(app *state.App, key string, label func() string, onClick func(), color ...func(theme.Palette) s.Color) ui.Element {
	sz := Type(app)
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Padding(4, 6), s.Radius(6), s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.Disabled(s.Cursor(s.CursorDefault), s.Opacity(0.5)),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(label).Focusable().OnHover(hovered.Set).OnClick(onClick).
		OnKey(activate(onClick)).Children(func() {
		ui.Text(label).Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true), s.TextColor(func() s.Color {
			if len(color) > 0 {
				return color[0](app.Palette.Get())
			}
			return app.Palette.Get().Accent
		}))
	})
}

func activate(fn func()) func(ui.KeyEvent) bool {
	return func(ev ui.KeyEvent) bool {
		if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
			return false
		}
		fn()
		return true
	}
}

// Ink and Muted are Link colours.
func Ink(p theme.Palette) s.Color   { return p.Ink }
func Muted(p theme.Palette) s.Color { return p.Muted }
func Red(p theme.Palette) s.Color   { return p.Error }

// Fixed is a label that never changes.
func Fixed(text string) func() string { return func() string { return text } }

// LinkOff is a Link that can be disabled.
func LinkOff(app *state.App, key string, label func() string, disabled func() bool, onClick func()) ui.Element {
	off := func() bool { return disabled != nil && disabled() }
	el := Link(app, key, label, func() {
		if !off() {
			onClick()
		}
	})
	if disabled != nil {
		el.Disabled(disabled).Style(s.Opacity(func() float32 {
			if off() {
				return 0.45
			}
			return 1
		}))
	}
	return el
}

// CodeButton is a large monospace code that copies on click; dashed outlines it.
func CodeButton(app *state.App, key string, title func() string, code string, dashed bool, onClick func()) ui.Element {
	sz := Type(app)
	hovered := ui.NewSignal(false)
	el := ui.Box().Style(
		s.Padding(2, 8), s.Radius(8), s.NoShrink(true), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Key(key).Role(ui.RoleButton).Label(title).Tooltip(title).Focusable().OnHover(hovered.Set).OnClick(onClick).
		OnKey(func(ev ui.KeyEvent) bool {
			if ev.Mods != 0 || ev.Key != ui.KeyEnter && ev.Key != ui.KeySpace {
				return false
			}
			onClick()
			return true
		})
	if dashed {
		el.Style(s.Padding(2, 12), s.BorderWidth(1), s.BorderStyle(s.Dashed), s.BorderColor(func() s.Color { return app.Palette.Get().Line }))
	}
	el.Children(func() {
		ui.Text(code).Style(
			s.Font(theme.MonoFont), s.FontSize(sz.Display), s.FontWeight(s.Semibold),
			s.LetterSpacing(func() float32 { return sz.Display() * 0.1 }),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
	return el
}
