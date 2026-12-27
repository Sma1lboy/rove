package kit

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

// ChipsProps describes a row of radio chips. Key, Label, Value, Picks and
// OnPick are required.
type ChipsProps struct {
	Key      string
	Label    func() string
	Value    func() string
	Picks    []Pick
	Column   bool
	UpDown   bool
	Disabled func() bool
	OnPick   func(string)
	OnEnter  func()
}

// Chips is rove-web's ChipRow: one Tab stop on the chosen chip, the arrows of
// its direction (or h/l; UpDown takes up and down on a wrapping row) move and
// choose, Enter runs OnEnter. It returns the
// chosen chip.
func Chips(app *state.App, p ChipsProps) ui.Element {
	sz := Type(app)
	group := ui.Box().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true))
	orientation := ui.Horizontal
	if p.Column {
		group.Style(s.Direction(s.Vertical))
		orientation = ui.Vertical
	} else {
		group.Style(s.Direction(s.Horizontal))
	}
	if p.UpDown {
		orientation = ui.Vertical
	}
	off := func() bool { return p.Disabled != nil && p.Disabled() }
	var chosen ui.Element
	chips := make([]ui.Element, len(p.Picks))
	group.Role(ui.RoleRadioGroup).Label(p.Label).FocusGroup(orientation).Children(func() {
		for i, pick := range p.Picks {
			on := func() bool { return p.Value() == pick.Value }
			hovered := ui.NewSignal(false)
			choose := func(n int) {
				if off() {
					return
				}
				n = (n + len(p.Picks)) % len(p.Picks)
				p.OnPick(p.Picks[n].Value)
				chips[n].Focus()
			}
			chips[i] = ui.Box().Style(
				s.Padding(4, 12), s.Radius(8), s.BorderWidth(1), s.Cursor(s.CursorPointer),
				s.BorderColor(func() s.Color {
					if on() {
						return app.Palette.Get().Accent
					}
					return app.Palette.Get().Line
				}),
				s.Background(func() s.Color {
					pal := app.Palette.Get()
					if on() {
						return pal.AccentSoft
					}
					if hovered.Get() {
						return pal.Hover
					}
					return s.Transparent
				}),
				s.Opacity(func() float32 {
					if off() {
						return 0.5
					}
					return 1
				}),
			).Key(p.Key + ":" + pick.Value).Role(ui.RoleRadio).Checked(on).Label(pick.Label).Focusable().
				OnHover(hovered.Set).
				OnClick(func() { choose(i) }).
				OnKey(func(ev ui.KeyEvent) bool {
					if ev.Mods != 0 {
						return false
					}
					back, forward := ui.KeyLeft, ui.KeyRight
					if p.Column || p.UpDown {
						back, forward = ui.KeyUp, ui.KeyDown
					}
					switch {
					case ev.Key == back || !p.Column && !p.UpDown && ev.Key == ui.KeyH:
						choose(i - 1)
					case ev.Key == forward || !p.Column && !p.UpDown && ev.Key == ui.KeyL:
						choose(i + 1)
					case ev.Key == ui.KeyEnter && p.OnEnter != nil:
						if !off() {
							p.OnEnter()
						}
					case ev.Key == ui.KeyEnter || ev.Key == ui.KeySpace:
						choose(i)
					default:
						return false
					}
					return true
				})
			chips[i].Children(func() {
				ui.Text(pick.Label).Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.TextColor(func() s.Color {
					if on() {
						return app.Palette.Get().Ink
					}
					return app.Palette.Get().Muted
				}))
			})
			if i == 0 || on() {
				chosen = chips[i]
			}
		}
	})
	return chosen
}
