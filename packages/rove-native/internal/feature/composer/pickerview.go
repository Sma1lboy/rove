package composer

import (
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func pickerView(app *state.App, h feature.ComposerHandle, anchor ui.Element) {
	sc := stateOf(app)
	sc.bind(h)
	size := anchor.Size()
	sc.cardH = func() float32 { return size.Get().Height }
	if !sc.toastInstalled {
		sc.toastInstalled = true
		sc.installToastViewport()
	}
	ui.AfterFrame(func() {
		sc.syncSelection(h)
		if h.Draft == nil || h.Caret == nil {
			return
		}
		draft := h.Draft()
		caret := h.Caret()
		if draft == sc.lastDraft && caret == sc.caret.Peek() {
			return
		}
		sc.lastDraft = draft
		sc.caret.Set(caret)
		sc.refresh()
	})
	anchor.OnFocusLeave(func() {
		if sc.open.Peek() {
			sc.dismissed = sc.token
			sc.open.Set(false)
		}
	})
	ui.Show(func() bool { return sc.open.Get() && (len(sc.items.Get()) > 0 || !sc.loading.Get()) }, func() {
		ui.AttachTo(anchor, ui.Placement{Side: ui.SideTop, Align: s.Start, Offset: 8, MatchWidth: true}, func(panel ui.Element) {
			popoverPanel(app, panel)
			panel.Style(s.Width(s.Fill), s.MaxWidth(s.Percent(100)), s.Overflow(s.Clip))
			ui.Show(func() bool { return len(sc.items.Get()) == 0 }, func() {
				ui.Text(func() string { return i18n.T("composer.pickNone") }).Style(
					s.Padding(8, 12), s.FontSize(kit.Type(app).Meta),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}, func() {
				ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(288)).Children(func() {
					ui.For(sc.items, func(it pickerItem) string { return it.Key }, func(it pickerItem) {
						if it.Index == 0 || sc.items.Peek()[it.Index-1].Group != it.Group {
							ui.Text(func() string { return i18n.T("composer.pickGroup." + it.Group) }).Style(
								s.Padding(8, 12, 4, 12), s.FontSize(kit.Type(app).Meta), s.FontWeight(s.Medium),
								s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
							)
						}
						pickerRow(app, sc, it)
					})
				})
			})
		})
	}, func() {})
}

func pickerRow(app *state.App, sc *composerState, it pickerItem) {
	selected := func() bool { return sc.cursor.Get() == it.Index }
	label := it.Name
	if it.Note != "" {
		label = it.Name + " — " + it.Note
	}
	ui.Row().Key("composer-pick:"+it.Key).Role(ui.RoleButton).Label(label).KeepFocus().
		OnPointer(func(ev ui.PointerEvent) {
			if ev.Kind == ui.PointerMove && sc.cursor.Peek() != it.Index {
				sc.cursor.Set(it.Index)
			}
		}).
		OnClick(func() { sc.accept(it) }).
		Style(
			s.Height(32), s.Width(s.Fill), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
			s.Radius(8), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color {
				if selected() {
					return app.Palette.Get().Hover
				}
				return s.Transparent
			}),
		).Children(func() {
		if it.Group == "session" {
			icons.Icon("at").Style(
				s.Width(14), s.Height(14), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		ui.Text(it.Name).Style(
			s.FontSize(kit.Type(app).Body), s.FontWeight(s.Medium), s.SingleLine(true),
			s.MaxWidth(s.Percent(60)), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if it.Note != "" {
			ui.Text(it.Note).Style(
				s.FontSize(kit.Type(app).Meta), s.Grow(1), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
	})
}
