package composer

import (
	"fmt"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func attachmentsArea(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	filesView(app, sc, h, sc.pendingSig.Get)
}

func filesView(app *state.App, sc *composerState, h feature.ComposerHandle, pending func() []pendingAttachment) {
	ui.Show(func() bool {
		return len(pending()) > 0 || len(h.Attachments()) > 0
	}, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(8, 8, 4, 12), s.Gap(8), s.Align(s.Center), s.Wrap(true),
		).Children(func() {
			ui.For(h.Attachments, func(a feature.Attachment) string { return a.ID }, func(a feature.Attachment) {
				attachmentCard(app, sc, h, a)
			})
			ui.For(pending, func(p pendingAttachment) string { return p.Key }, func(p pendingAttachment) {
				pendingCard(app, sc, p, pending)
			})
		})
		ui.Show(func() bool { return len(pending()) > 0 }, func() {
			ui.Column().Style(s.Width(s.Fill), s.Padding(0, 12, 4, 12), s.Gap(2)).Children(func() {
				ui.For(pending, func(p pendingAttachment) string {
					return p.Key + "\x00" + pendingDetail(p)
				}, func(p pendingAttachment) {
					pendingLine(app, sc, p)
				})
			})
		}, func() {})
	}, func() {})
}

func attachButton(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	attachButtonView(app, sc, h)
}

func attachButtonView(app *state.App, sc *composerState, h feature.ComposerHandle) {
	hovered := ui.NewSignal(false)
	ui.Button("").Key("composer-attach").
		Label(func() string { return i18n.T("composer.attach") }).
		Tooltip(func() string { return i18n.T("composer.attach") }).
		KeepFocus().
		OnHover(hovered.Set).
		OnClick(func() {
			at := h
			task, tab := h.TaskID(), h.TabID()
			if task == "" {
				return
			}
			at.TaskID = func() string { return task }
			at.TabID = func() string { return tab }
			go func() {
				paths, err := sc.pickFiles()
				if err != nil {
					sc.dispatch(func() { sc.toastError(i18n.T("composer.pickFilesFailed") + ": " + kit.ErrorText(err)) })
					return
				}
				if len(paths) > 0 {
					sc.dispatch(func() { sc.attachPaths(at, paths) })
				}
			}()
		}).
		Style(iconToolStyle(app)).Children(func() {
		icons.Icon("paperclip").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if hovered.Get() {
					return app.Palette.Get().Ink
				}
				return app.Palette.Get().Muted
			}),
		)
	})
}

func dropHook(app *state.App, h feature.ComposerHandle, paths []string) {
	sc := stateOf(app)
	sc.handle = h
	if h.TaskID() == "" || len(paths) == 0 {
		return
	}
	sc.syncSelection(h)
	sc.attachPaths(h, paths)
}

func pasteHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	if k.Key != ui.KeyV || k.Mods != ui.Cmd {
		return false
	}
	if h.Composing != nil && h.Composing() {
		return false
	}
	sc := stateOf(app)
	sc.handle = h
	if h.TaskID() == "" {
		return false
	}
	png, files := sc.clip()
	if len(files) > 0 {
		sc.attachPaths(h, files)
		return true
	}
	if len(png) > 0 {
		sc.attachImage(h, "pasted-image.png", png)
		return true
	}
	return false
}

func fileFace(app *state.App, name string) {
	ext := ""
	if i := strings.LastIndex(name, "."); i >= 0 && i < len(name)-1 {
		ext = strings.ToLower(name[i+1:])
	}
	if len(ext) > 4 {
		ext = ext[:4]
	}
	if ext == "" {
		ext = "file"
	}
	ui.Column().Style(
		s.Width(56), s.Height(56), s.Padding(8), s.Justify(s.SpaceBetween), s.Align(s.Start),
		s.Radius(8), s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		icons.Icon("file").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Text(strings.ToUpper(ext)).Style(
			s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func imageFace(src func() ui.ImageSource, app *state.App) {
	ui.Box().Style(
		s.Width(56), s.Height(56), s.Radius(8), s.Overflow(s.Clip),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().LineFaint }),
	).Children(func() {
		ui.Image(func() ui.ImageSource { return src() }).Fit(ui.Cover).
			Style(s.Width(s.Fill), s.Height(s.Fill))
	})
}

func pendingDetail(p pendingAttachment) string {
	switch {
	case p.Failed != "":
		return p.Failed
	case p.Waiting:
		return strings.ReplaceAll(i18n.T("composer.uploadWaiting"), "{percent}", strconv.Itoa(p.Percent))
	}
	return strings.ReplaceAll(i18n.T("composer.uploading"), "{percent}", strconv.Itoa(p.Percent))
}

func pendingCard(app *state.App, sc *composerState, p pendingAttachment, pending func() []pendingAttachment) {
	face := func() pendingAttachment {
		for _, now := range pending() {
			if now.Key == p.Key {
				return now
			}
		}
		return p
	}
	ui.Box().Key("composer-pending:"+p.Key).Label(p.Name).
		Tooltip(func() string { return p.Name + " · " + pendingDetail(face()) }).
		Style(s.Width(56), s.Height(56), s.Radius(8), s.Overflow(s.Clip)).Children(func() {
		ui.Show(func() bool { return face().Bitmap != nil }, func() {
			imageFace(func() ui.ImageSource { return face().Bitmap }, app)
		}, func() {
			fileFace(app, p.Name)
		})
		ui.Box().Style(
			s.Position(s.Absolute), s.Left(0), s.Bottom(0), s.Height(6),
			s.Dynamic(func() s.Attr {
				if now := face(); now.Failed == "" {
					return s.Width(s.Percent(float32(now.Percent)))
				}
				return s.Width(s.Percent(100))
			}),
			s.Background(func() s.Color {
				if face().Failed != "" {
					return app.Palette.Get().Error
				}
				return app.Palette.Get().Accent
			}),
		)
		removeButton(app, "composer-pending-remove:"+p.Key, p.Name, nil, func() { sc.removeUpload(p.Key) })
	})
}

func pendingLine(app *state.App, sc *composerState, p pendingAttachment) {
	ui.Row().Key("composer-pending-line:"+p.Key).Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
		ui.Text(p.Name).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.MaxWidth(s.Percent(40)),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(pendingDetail(p)).Style(
			s.FontSize(kit.Type(app).Meta), s.SingleLine(true), s.Grow(1),
			s.TextColor(func() s.Color {
				switch {
				case p.Failed != "":
					return app.Palette.Get().Error
				case p.Waiting:
					return app.Palette.Get().Warning
				}
				return app.Palette.Get().Subtle
			}),
		)
		if p.Failed != "" {
			kit.Button(app, kit.ButtonProps{
				Key: "composer-pending-retry:" + p.Key, Label: func() string { return i18n.T("composer.retry") }, Height: 22,
				OnClick: func() { sc.retryUpload(p.Key) },
			}).KeepFocus()
		}
	})
}

func removeButton(app *state.App, key, name string, hovered *ui.Signal[bool], run func()) {
	focused := ui.NewSignal(false)
	boxButton(ui.Box().Key(key).
		Label(fmt.Sprintf(i18n.T("composer.removeAttachment"), name)).
		KeepFocus().
		OnFocus(focused.Set), run).
		Style(
			s.Position(s.Absolute), s.Top(4), s.Right(4), s.Width(20), s.Height(20),
			s.Radius(999), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 1, Blur: 3, Color: shadowColor(app)}),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
			s.Opacity(func() float32 {
				if hovered == nil || hovered.Get() || focused.Get() {
					return 1
				}
				return 0
			}),
		).Children(func() {
		icons.Icon("close").Style(
			s.Width(12), s.Height(12),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func attachmentCard(app *state.App, sc *composerState, h feature.ComposerHandle, a feature.Attachment) {
	if a.Kind == "image" {
		sc.ensureThumb(h.TaskID(), a.Path)
	}
	hovered := ui.NewSignal(false)
	ui.Box().Key("composer-attachment:"+a.ID).
		Tooltip(a.Name).
		OnHover(hovered.Set).
		Style(s.Width(56), s.Height(56)).Children(func() {
		if a.Kind == "image" {
			ui.Show(func() bool {
				_, ok := sc.thumbsSig.Get()[a.Path]
				return ok
			}, func() {
				imageFace(func() ui.ImageSource { return sc.thumbsSig.Get()[a.Path] }, app)
			}, func() {
				fileFace(app, a.Name)
			})
		} else {
			fileFace(app, a.Name)
		}
		removeButton(app, "composer-attachment-remove:"+a.ID, a.Name, hovered, func() { h.RemoveAttachment(a.ID) })
	})
}
