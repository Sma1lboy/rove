package gateask

import (
	"fmt"
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var saysBest = regexp.MustCompile(`(?i)\s*[(（](recommended|推荐)[)）]\s*$`)

func Label(label string, recommended bool) (string, bool) {
	text := saysBest.ReplaceAllString(label, "")
	if text != "" && text != label {
		return text, true
	}
	return label, recommended
}

func OptionLabel(options []state.Option, key string) string {
	for _, o := range options {
		if o.Key == key {
			text, _ := Label(o.Label, false)
			return text
		}
	}
	return key
}

func sizes(app *state.App) theme.TypeScale {
	return theme.Type(func() float64 { return app.Prefs.Get().UIFontSize })
}

func pal(app *state.App) theme.Palette { return app.Palette.Get() }

func Question(app *state.App, key, text string, size func() float32, onSkip func()) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Start)).Children(func() {
		ui.Text(text).Selectable().Style(
			s.FontSize(size), s.LineHeight(theme.BodyLineHeight), s.Grow(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return pal(app).Ink }),
		)
		if onSkip == nil {
			return
		}
		hovered := ui.NewSignal(false)
		label := func() string { return i18n.T("gate.skip") }
		ui.Button("").Key(key+":skip").Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(onSkip).
			Style(s.Width(24), s.Height(24), s.Padding(0), s.Radius(999), s.NoShrink(true), s.BorderWidth(0),
				s.Background(func() s.Color {
					if hovered.Get() {
						return pal(app).Hover
					}
					return s.Transparent
				}),
			).Children(func() {
			icons.Icon("close").Style(s.Width(14), s.Height(14), s.TextColor(func() s.Color {
				if hovered.Get() {
					return pal(app).Ink
				}
				return pal(app).Muted
			}))
		})
	})
}

var onlyLinks = regexp.MustCompile(`^(?:\[[^\]\n]+\]\(rove://[^)\s]+\)\n?)+$`)

var linkText = regexp.MustCompile(`\[([^\]\n]+)\]\(rove://[^)\s]+\)`)

func Context(app *state.App, text string) {
	if text == "" {
		return
	}
	if onlyLinks.MatchString(text) {
		text = strings.TrimSpace(linkText.ReplaceAllString(text, "$1"))
	}
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(192), s.BorderWidth(0, 0, 0, 2),
		s.BorderColor(func() s.Color { return pal(app).Line }), s.PaddingLeft(8),
	).Children(func() {
		ui.Text(text).Selectable().Style(
			s.FontSize(sizes(app).Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
			s.TextColor(func() s.Color { return pal(app).Muted }),
		)
	})
}

type ChoicesProps struct {
	Key         string
	Options     []state.Option
	Recommended string
	Chosen      func() string
	Busy        func() bool
	Size        func() float32
	OnPick      func(key string)
}

func Choices(app *state.App, p ChoicesProps) {
	if len(p.Options) == 0 {
		return
	}
	sz := sizes(app)
	chosen := p.Chosen
	if chosen == nil {
		chosen = func() string { return "" }
	}
	busy := func() bool { return (p.Busy != nil && p.Busy()) || chosen() != "" }
	ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.PaddingTop(2)).Children(func() {
		for _, option := range p.Options {
			opt := option
			text, best := Label(opt.Label, p.Recommended != "" && opt.Key == p.Recommended)
			picked := func() bool { return chosen() == opt.Key }
			hovered := ui.NewSignal(false)
			weight := s.Regular
			if best {
				weight = s.Semibold
			}
			ui.Button("").Key(p.Key+":"+opt.Key).Label(opt.Label).Disabled(busy).OnHover(hovered.Set).
				OnClick(func() {
					if !busy() {
						p.OnPick(opt.Key)
					}
				}).
				Style(
					s.Width(s.Fill), s.MinHeight(36), s.Padding(10, 12), s.Radius(8), s.Gap(8),
					s.Align(s.Start), s.BorderWidth(0),
					s.Background(func() s.Color {
						switch {
						case picked():
							return pal(app).AccentSoft
						case hovered.Get():
							return pal(app).Hover
						}
						return pal(app).Inset
					}),
					s.Opacity(func() float32 {
						if busy() && !picked() {
							return 0.7
						}
						return 1
					}),
				).Children(func() {
				ui.Row().Style(s.Width(14), s.Height(20), s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true)).Children(func() {
					ui.Dynamic(func() {
						switch {
						case picked():
							icons.Icon("check").Style(s.Width(14), s.Height(14), s.TextColor(pal(app).Success))
						case best:
							icons.Icon("star-filled").Style(s.Width(14), s.Height(14), s.TextColor(pal(app).Accent))
						default:
							ui.Box().Style(s.Width(4), s.Height(4), s.Radius(999), s.Background(pal(app).LineActive))
						}
					})
				})
				ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2), s.Align(s.Start)).Children(func() {
					ui.Text(text).Style(
						s.FontSize(p.Size), s.FontWeight(weight), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
						s.TextColor(func() s.Color { return pal(app).Ink }),
					)
					if opt.Detail != "" {
						ui.Text(opt.Detail).Style(
							s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true),
							s.TextColor(func() s.Color { return pal(app).Muted }),
						)
					}
				})
				ui.Row().Style(s.Align(s.Center), s.NoShrink(true), s.Gap(6)).Children(func() {
					ui.Dynamic(func() {
						if picked() {
							ui.Text(func() string { return i18n.T("gate.selected") }).Style(
								s.FontSize(sz.Meta), s.TextColor(pal(app).Success))
							return
						}
						icons.Icon("chevron-right").Style(s.Width(14), s.Height(14), s.TextColor(pal(app).Subtle))
					})
				})
			})
		}
	})
}

func Answered(app *state.App, answer string) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
		icons.Icon("check").Style(s.Width(14), s.Height(14), s.NoShrink(true),
			s.TextColor(func() s.Color { return pal(app).Success }))
		ui.Text(func() string { return fmt.Sprintf(i18n.T("gate.answered"), answer) }).Style(
			s.FontSize(sizes(app).Body), s.Grow(1), s.Wrap(true),
			s.TextColor(func() s.Color { return pal(app).Ink }))
	})
}

type OwedProps struct {
	Key    string
	Answer string
	Unsure bool
	Busy   func() bool
	Resend func()
}

func Owed(app *state.App, p OwedProps) {
	sz := sizes(app)
	busy := func() bool { return p.Busy != nil && p.Busy() }
	ui.Column().Key(p.Key).Style(
		s.Width(s.Fill), s.Padding(10, 12), s.Gap(6), s.Radius(8), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return pal(app).Warning.Mix(pal(app).Line, 0.6) }),
		s.Background(func() s.Color { return pal(app).Surface }),
	).Children(func() {
		if p.Answer != "" {
			ui.Text(p.Answer).Selectable().Style(
				s.FontSize(sz.Meta), s.LineHeight(theme.BodyLineHeight), s.Wrap(true), s.MaxLines(3),
				s.TextColor(func() s.Color { return pal(app).Ink }))
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			icons.Icon("alert-triangle").Style(s.Width(14), s.Height(14), s.NoShrink(true),
				s.TextColor(func() s.Color { return pal(app).Warning }))
			ui.Text(func() string {
				if p.Unsure {
					return i18n.T("gate.unsure")
				}
				return i18n.T("gate.notArrived")
			}).Style(s.FontSize(sz.Meta), s.Grow(1), s.TextColor(func() s.Color { return pal(app).Muted }))
			hovered := ui.NewSignal(false)
			label := func() string { return i18n.T("gate.resend") }
			ui.Button("").Key(p.Key+":resend").Label(label).Disabled(busy).OnHover(hovered.Set).
				OnClick(p.Resend).Style(s.Height(24), s.Padding(0, 8), s.Radius(6), s.BorderWidth(0), s.NoShrink(true),
				s.Background(func() s.Color {
					if hovered.Get() {
						return pal(app).Hover
					}
					return s.Transparent
				}),
			).Children(func() {
				ui.Text(label).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color {
					if busy() {
						return pal(app).Subtle
					}
					return pal(app).Accent
				}))
			})
		})
		if p.Unsure {
			ui.Text(func() string { return i18n.T("gate.mayRepeat") }).Style(
				s.FontSize(sz.Meta), s.TextColor(func() s.Color { return pal(app).Muted }))
		}
	})
}

type StepsProps struct {
	Key     string
	Count   int
	Current func() int
	Done    func(i int) bool
	Busy    func() bool
	OnPick  func(i int)
}

func Steps(app *state.App, p StepsProps) {
	if p.Count < 2 {
		return
	}
	sz := sizes(app)
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Overflow(s.Clip)).Children(func() {
		for i := range p.Count {
			label := func() string {
				if p.Done(i) {
					return fmt.Sprintf("✓ %d", i+1)
				}
				return fmt.Sprintf("%d", i+1)
			}
			ui.Button("").Key(fmt.Sprintf("%s:step:%d", p.Key, i)).Label(label).
				Disabled(func() bool { return p.Busy != nil && p.Busy() }).
				OnClick(func() { p.OnPick(i) }).
				Style(s.MinWidth(28), s.Height(24), s.Padding(0, 8), s.Radius(6), s.BorderWidth(1),
					s.BorderColor(func() s.Color {
						if p.Current() == i {
							return pal(app).Accent
						}
						return pal(app).Line
					}),
					s.Background(func() s.Color {
						if p.Current() == i {
							return pal(app).AccentSoft
						}
						return s.Transparent
					}),
				).Children(func() {
				ui.Text(label).Style(s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.TextColor(func() s.Color {
					if p.Done(i) {
						return pal(app).Success
					}
					return pal(app).Muted
				}))
			})
		}
	})
}
