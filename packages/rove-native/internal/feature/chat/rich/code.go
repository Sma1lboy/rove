package rich

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/kit"
	"rove-native/internal/theme"
)

func (v *View) codeBlock(b *markdown.CodeBlockView) {
	v.pre(func() string { return strings.TrimSuffix(b.Code(), "\n") })
}

// pre is a plain code block with a copy button that shows on hover.
func (v *View) pre(code func() string) {
	sz := v.size()
	hovered := ui.NewSignal(false)
	ui.Row().Style(s.Width(s.Fill), s.Gap(2), s.Align(s.Start)).OnHover(hovered.Set).Children(func() {
		ui.Column().Style(
			s.Grow(1), s.MinWidth(0), s.Radius(6), s.Overflow(s.Clip),
			s.Background(v.color(inset)), s.BorderWidth(1), s.BorderColor(v.color(line)),
		).Children(func() {
			ui.Column().Style(s.Width(s.Fill), s.Overflow(s.ScrollX), s.Align(s.Start)).Children(func() {
				ui.Text(code).Selectable().Style(
					s.Padding(8), s.NoShrink(true), s.NoWrap(true),
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.LineHeight(1.45),
					s.FontFeatures(func() string {
						if v.env.App.Prefs.Get().FontLigatures {
							return ""
						}
						return "liga=0, calt=0"
					}),
					s.TextColor(v.color(ink)),
				)
			})
		})
		v.copyIcon(hovered, code)
	})
}

// copied returns a flag that stays up for two seconds after a copy.
func copied(text func() string) (*ui.Signal[bool], func()) {
	done := ui.NewSignal(false)
	c := ui.Current()
	var cancel func()
	ui.OnCleanup(func() {
		if cancel != nil {
			cancel()
		}
	})
	return done, func() {
		c.WriteClipboard(text())
		done.Set(true)
		if cancel != nil {
			cancel()
		}
		cancel = c.After(2*time.Second, func() { done.Set(false) })
	}
}

func (v *View) copyIcon(rowHovered *ui.Signal[bool], text func() string) {
	done, copy := copied(text)
	focused := ui.NewSignal(false)
	kit.IconButton(v.env.App, kit.IconButtonProps{
		Key: "chat-copy-code", Label: label("chatrich.copyCode"), OnClick: copy, IconSize: 14,
		IconName: func() string {
			if done.Get() {
				return "check"
			}
			return "copy"
		},
	}).OnFocus(focused.Set).Style(s.Opacity(func() float32 {
		if rowHovered.Get() || focused.Get() || done.Get() {
			return 1
		}
		return 0
	}))
}
