package newsession

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

func composerCardView(app *state.App, ns *session) ui.Element {
	dragOver := ui.NewSignal(false)
	card := ui.Column().Style(
		s.Width(s.Fill), s.Radius(12), s.Gap(8),
		s.Padding(8, 12, 8, 12),
		s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.FocusWithin(s.BorderColor(s.Palette.Accent)),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			return p.Paper.Mix(p.Surface, 0.65)
		}),
	)
	card.OnFileDragOver(dragOver.Set)
	card.OnFileDrop(func(files []string) {
		dragOver.Set(false)
		ns.handleDroppedFiles(files)
	})
	card.Children(func() {
		attachmentsArea(app, ns)
		promptArea(app, ns)
		ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Align(s.Center)).Children(func() {
			attachButton(app, ns)
			ui.Box().Style(s.Grow(1))
			startButton(app, ns)
		})
		ui.Show(dragOver, func() {
			ui.Box().Style(
				s.Position(s.Absolute), s.Top(0), s.Right(0), s.Bottom(0), s.Left(0),
				s.Radius(12), s.Align(s.Center), s.Justify(s.Center),
				s.BorderWidth(2), s.BorderColor(s.Palette.Accent),
				s.Background(func() s.Color {
					p := app.Palette.Get()
					return p.Surface.Mix(p.Paper, 0.12)
				}),
			).Children(func() {
				ui.Text(func() string { return i18n.T("newsession.dropHint") }).Style(
					s.FontSize(typeScale(app).Body), s.TextColor(s.Palette.Accent),
				)
			})
		}, func() {})
	})
	return card
}

func promptArea(app *state.App, ns *session) {
	ta := ui.TextAreaBase(ns.prompt)
	ns.editor = ta
	ta.Lines(1, 10).
		Placeholder(func() string {
			if ns.shellActive() {
				return i18n.T("newsession.shellPlaceholder")
			}
			return i18n.T("newsession.placeholder")
		}).
		OnTextKey(func(k ui.TextKey) bool {
			if ns.editor != nil && ns.editor.Valid() && ns.editor.Composing() {
				return false
			}
			text := k.Text()
			if k.Key == ui.KeyEscape && k.Mods == 0 {
				return false
			}
			if k.Key == ui.KeyV && k.Mods == ui.Cmd {
				png, files := ns.clip()
				if len(files) > 0 {
					ns.attachPaths(files)
					return true
				}
				if len(png) > 0 {
					ns.attachImage("pasted-image.png", png)
					return true
				}
				return false
			}
			if k.Key != ui.KeyEnter {
				return false
			}
			if k.Mods&(ui.Cmd|ui.Ctrl) != 0 && k.Mods&ui.Alt == 0 {
				ns.start(nil)
				return true
			}
			if k.Mods&(ui.Cmd|ui.Ctrl|ui.Alt) != 0 || k.Mods == ui.Shift {
				return false
			}
			if k.Mods != 0 {
				return false
			}
			caret := utf8.RuneCountInString(text)
			if ns.editor != nil && ns.editor.Valid() {
				start, _ := ns.editor.TextSelection()
				caret = start
			}
			if insideFence(text, caret) {
				return false
			}
			ns.start(nil)
			return true
		}).
		Disabled(func() bool { return ns.busy.Get() }).
		Style(
			s.Width(s.Fill), s.MinHeight(func() float32 { return typeScale(app).Meta() * 4.5 }), s.Padding(2, 0, 2, 0),
			s.FontSize(typeScale(app).Meta), s.LineHeight(1.5),
			s.TextColor(s.Palette.Text),
			s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
		).
		Key("newsession-prompt").
		Label(func() string { return i18n.T("newsession.placeholder") }).
		Ref(&ns.editorEl)
	ui.Watch(ns.prompt.Get, func(v, _ string) { ns.markDirty() })
}

func insideFence(text string, caret int) bool {
	runes := []rune(text)
	if caret < 0 {
		caret = 0
	}
	if caret > len(runes) {
		caret = len(runes)
	}
	return strings.Count(string(runes[:caret]), "```")%2 == 1
}

func attachmentsArea(app *state.App, ns *session) {
	ui.Show(func() bool {
		return len(ns.pending.Get()) > 0 || len(ns.attachments.Get()) > 0
	}, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(2, 2, 6, 2), s.Gap(8), s.Align(s.Center), s.Wrap(true),
		).Children(func() {
			ui.For(ns.attachments, func(a attachment) string { return a.ID }, func(a attachment) {
				attachmentCard(app, ns, a)
			})
			ui.For(ns.pending, func(p pendingAttachment) string { return p.Key }, func(p pendingAttachment) {
				pendingCard(app, ns, p)
			})
		})
	}, func() {})
}

func attachButton(app *state.App, ns *session) ui.Element {
	btn := iconAction(app, "newsession-attach", "paperclip",
		func() string { return i18n.T("newsession.attach") }, func() {
			if ns.busyFlag {
				return
			}
			go func() {
				paths, err := ns.pickFiles()
				if err != nil {
					ns.dispatch(func() {
						ns.clearError()
						ns.errMsg.Set(i18n.T("newsession.pickFilesFailed") + ": " + startErrorText(err))
					})
					return
				}
				if len(paths) > 0 {
					ns.dispatch(func() { ns.attachPaths(paths) })
				}
			}()
		})
	btn.Tooltip(func() string { return i18n.T("newsession.attachHint") })
	btn.Disabled(func() bool { return ns.busy.Get() })
	btn.Style(s.Width(28), s.Height(28))
	return btn
}

func startButton(app *state.App, ns *session) {
	hovered := ui.NewSignal(false)
	ready := func() bool {
		if ns.blocked.Get() || ns.busy.Get() {
			return false
		}
		return strings.TrimSpace(ns.prompt.Get()) != "" || ns.shellActive() || len(ns.attachments.Get()) > 0
	}
	label := func() string { return i18n.T("newsession.start") }
	btn := ui.Box().Key("newsession-start").Label(label).Tooltip(label).OnHover(hovered.Set)
	boxButton(btn, func() { ns.start(nil) })
	btn.Disabled(func() bool { return !ready() })
	btn.Style(
		s.Width(32), s.Height(32), s.Radius(999), s.Padding(0), s.Align(s.Center), s.Justify(s.Center),
		s.BorderWidth(0), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			p := app.Palette.Get()
			if !ready() {
				return p.Inset
			}
			if hovered.Get() {
				return p.AccentHover
			}
			return p.Accent
		}),
		s.Disabled(s.Cursor(s.CursorDefault)),
	).Children(func() {
		icon("arrow-up").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color {
				if ready() {
					return app.Palette.Get().Paper
				}
				return app.Palette.Get().Subtle
			}),
		)
	})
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
		icon("file").Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Text(strings.ToUpper(ext)).Style(
			s.Font("monospace"), s.FontSize(typeScale(app).Meta), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
}

func imageFace(src func() ui.ImageSource) {
	ui.Box().Style(
		s.Width(56), s.Height(56), s.Radius(8), s.Overflow(s.Clip),
	).Children(func() {
		ui.Image(func() ui.ImageSource { return src() }).Fit(ui.Cover).
			Style(s.Width(s.Fill), s.Height(s.Fill))
	})
}

func pendingCard(app *state.App, ns *session, p pendingAttachment) {
	ui.Box().Key("newsession-pending:"+p.Key).Label(p.Name).
		Tooltip(func() string { return p.Name + " · " + i18n.T("newsession.uploading") }).
		Style(s.Width(56), s.Height(56), s.Opacity(0.5)).Children(func() {
		if p.Thumb != nil {
			bm := p.Thumb
			imageFace(func() ui.ImageSource { return bm })
		} else {
			fileFace(app, p.Name)
		}
	})
}

func attachmentCard(app *state.App, ns *session, a attachment) {
	if a.Kind == "image" {
		ns.ensureThumb(a.Path)
	}
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(false)
	ui.Box().Key("newsession-attachment:"+a.ID).
		Tooltip(a.Name).
		OnHover(hovered.Set).
		Style(s.Width(56), s.Height(56)).Children(func() {
		if a.Kind == "image" {
			ui.Show(func() bool {
				_, ok := ns.thumbs.Get()[a.Path]
				return ok
			}, func() {
				imageFace(func() ui.ImageSource { return ns.thumbs.Get()[a.Path] })
			}, func() {
				fileFace(app, a.Name)
			})
		} else {
			fileFace(app, a.Name)
		}
		remove := ui.Box().Key("newsession-attachment-remove:" + a.ID).
			Label(func() string { return fmt.Sprintf(i18n.T("newsession.removeAttachment"), a.Name) }).
			KeepFocus().OnFocus(focused.Set)
		boxButton(remove, func() { ns.removeAttachment(a.ID) })
		remove.Style(
			s.Position(s.Absolute), s.Top(4), s.Right(4), s.Width(20), s.Height(20),
			s.Radius(999), s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
			s.Background(func() s.Color { return app.Palette.Get().Menu }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			s.Shadow(s.BoxShadow{Y: 1, Blur: 3, Color: shadowColor(app)}),
			s.Hover(s.Background(s.Palette.SurfaceHover)),
			s.Dynamic(func() s.Attr {
				if hovered.Get() || focused.Get() {
					return s.Opacity(1)
				}
				return s.Opacity(0)
			}),
		).Children(func() {
			icon("close").Style(
				s.Width(12), s.Height(12),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}

func composerNote(app *state.App, ns *session) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
		ui.Show(func() bool { return ns.progress.Get() != "" }, func() {
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Spinner().Style(s.Width(14), s.Height(14))
				ui.Text(func() string { return ns.progress.Get() }).Style(
					s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}, func() {})
		ui.Show(func() bool { return ns.errMsg.Get() != "" }, func() {
			ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
				ui.Text(func() string { return ns.errMsg.Get() }).Style(
					s.FontSize(typeScale(app).Meta), s.Grow(1), s.MinWidth(0),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
				ui.Show(func() bool { return ns.retryable.Get() && !ns.blocked.Get() && !ns.busy.Get() }, func() {
					btn := ui.Button(func() string { return i18n.T("newsession.retry") }).Key("newsession-retry").
						OnClick(func() { ns.retry() })
					btn.Style(s.FontSize(typeScale(app).Meta), s.FontWeight(s.Medium), s.Height(26), s.Padding(0, 10), s.Radius(7))
				}, func() {})
			})
		}, func() {})
		ui.Show(func() bool {
			if ns.progress.Get() != "" || ns.errMsg.Get() != "" {
				return false
			}
			m := ns.machine.Get()
			if m == "" {
				return false
			}
			list := ns.repoLists.Get()[m]
			if !list.Loaded || ns.remoteProblem(m, list) != "" {
				return false
			}
			path := remoteCheckout(ns.remotePick.Get(), list.Repos)
			if path == "" {
				return false
			}
			return ns.probes.Get()[m+"\x00"+path].Denied
		}, func() {
			ui.Text(func() string {
				return fmt.Sprintf(i18n.T("newsession.remoteFolderDenied"), ns.remoteMachineName(ns.machine.Peek()))
			}).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
		}, func() {})
		ui.Show(func() bool {
			return ns.progress.Get() == "" && ns.errMsg.Get() == "" && !ns.busy.Get()
		}, func() {
			ui.Show(func() bool { return app.Conn.Get().Status != state.Open }, func() {
				ui.Text(func() string {
					if app.Conn.Get().Status == state.SignedOut {
						return i18n.T("newsession.signedOut")
					}
					return i18n.T("newsession.offlineHint")
				}).Style(s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Muted }))
			}, func() {})
		}, func() {})
	})
}

func composerNoteVisible(app *state.App, ns *session) bool {
	if ns.progress.Get() != "" || ns.errMsg.Get() != "" {
		return true
	}
	if m := ns.machine.Get(); m != "" {
		list := ns.repoLists.Get()[m]
		if list.Loaded && ns.remoteProblem(m, list) == "" {
			if path := remoteCheckout(ns.remotePick.Get(), list.Repos); path != "" {
				if ns.probes.Get()[m+"\x00"+path].Denied {
					return true
				}
			}
		}
	}
	return !ns.busy.Get() && app.Conn.Get().Status != state.Open
}

func (ns *session) nextPendingKey() string {
	ns.uploadSeq++
	return fmt.Sprintf("pending-%d", ns.uploadSeq)
}

func (ns *session) nextAttachmentID() string {
	ns.uploadSeq++
	return fmt.Sprintf("att-%d", ns.uploadSeq)
}

func (ns *session) attachPaths(paths []string) {
	for _, path := range paths {
		if path == "" {
			continue
		}
		key := ns.nextPendingKey()
		name := filepath.Base(path)
		ns.addPending(key, name, nil)
		go func(path, key, name string) {
			data, err := os.ReadFile(path)
			if err != nil {
				ns.dispatch(func() { ns.failUpload(key, err) })
				return
			}
			mimeType := attachmentMime(name, data)
			var thumb ui.ImageSource
			if strings.HasPrefix(mimeType, "image/") {
				if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
					thumb = bm
				}
			}
			if thumb != nil {
				ns.dispatch(func() { ns.setPendingThumb(key, thumb) })
			}
			ns.uploadBytes(key, name, mimeType, data)
		}(path, key, name)
	}
}

func (ns *session) attachImage(name string, data []byte) {
	key := ns.nextPendingKey()
	var thumb ui.ImageSource
	if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
		thumb = bm
	}
	ns.addPending(key, name, thumb)
	go func() {
		ns.uploadBytes(key, name, "image/png", data)
	}()
}

func attachmentMime(name string, data []byte) string {
	known := func(t string) string {
		if i := strings.IndexByte(t, ';'); i >= 0 {
			t = strings.TrimSpace(t[:i])
		}
		switch t {
		case "image/png", "image/jpeg", "image/gif", "image/webp", "application/pdf":
			return t
		}
		return ""
	}
	if t := known(mime.TypeByExtension(filepath.Ext(name))); t != "" {
		return t
	}
	if len(data) > 0 {
		return known(http.DetectContentType(data))
	}
	return ""
}

func (ns *session) uploadBytes(key, name, mimeType string, data []byte) {
	path, kind, err := ns.putAttachment(name, mimeType, data)
	ns.dispatch(func() {
		if err != nil {
			ns.failUpload(key, err)
			return
		}
		var thumb ui.ImageSource
		for _, p := range ns.pending.Peek() {
			if p.Key == key {
				thumb = p.Thumb
				break
			}
		}
		ns.removePending(key)
		if thumb != nil {
			ns.setThumb(path, thumb)
		}
		a := attachment{ID: ns.nextAttachmentID(), Name: name, Path: path, Kind: kind}
		next := append(slicesClone(ns.attachments.Peek()), a)
		ns.attachments.Set(next)
		ns.save()
		if ns.afterUpload && len(ns.pending.Peek()) == 0 {
			ns.afterUpload = false
			at := ns.retryAt
			ns.start(at)
		}
	})
}

func (ns *session) putAttachment(name, mimeType string, data []byte) (string, string, error) {
	const partBytes = 1 << 20
	kindOf := func(kind string) string {
		if kind == "" {
			return "file"
		}
		return kind
	}
	call := func(op string, args map[string]any, out any) error {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		return ns.request(ctx, op, args, out)
	}
	if len(data) <= partBytes {
		args := map[string]any{"name": name, "mime": mimeType, "data": base64.StdEncoding.EncodeToString(data)}
		var reply struct {
			Path string `json:"path"`
			Kind string `json:"kind"`
		}
		if err := call("attachment.put", args, &reply); err != nil {
			return "", "", err
		}
		return reply.Path, kindOf(reply.Kind), nil
	}
	upload := ""
	for offset := 0; offset < len(data); {
		end := min(offset+partBytes, len(data))
		args := map[string]any{
			"name": name, "mime": mimeType,
			"offset": offset, "data": base64.StdEncoding.EncodeToString(data[offset:end]),
			"done": end == len(data),
		}
		if upload != "" {
			args["upload"] = upload
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		if err := call("attachment.part", args, &reply); err != nil {
			return "", "", err
		}
		if reply.Path != "" {
			return reply.Path, kindOf(reply.Kind), nil
		}
		upload = reply.Upload
		offset = end
	}
	return "", "", errors.New("upload did not finish")
}

func (ns *session) addPending(key, name string, thumb ui.ImageSource) {
	next := append(slicesClone(ns.pending.Peek()), pendingAttachment{Key: key, Name: name, Thumb: thumb})
	ns.pending.Set(next)
}

func (ns *session) setPendingThumb(key string, thumb ui.ImageSource) {
	list := slicesClone(ns.pending.Peek())
	changed := false
	for i := range list {
		if list[i].Key == key && list[i].Thumb != thumb {
			list[i].Thumb = thumb
			changed = true
		}
	}
	if changed {
		ns.pending.Set(list)
	}
}

func (ns *session) removePending(key string) {
	list := ns.pending.Peek()
	kept := make([]pendingAttachment, 0, len(list))
	for _, p := range list {
		if p.Key != key {
			kept = append(kept, p)
		}
	}
	ns.pending.Set(kept)
}

func (ns *session) failUpload(key string, err error) {
	ns.removePending(key)
	ns.afterUpload = false
	ns.clearError()
	ns.errMsg.Set(i18n.T("newsession.uploadFailed") + ": " + startErrorText(err))
}

func (ns *session) removeAttachment(id string) {
	list := ns.attachments.Peek()
	kept := make([]attachment, 0, len(list))
	for _, a := range list {
		if a.ID != id {
			kept = append(kept, a)
		}
	}
	ns.attachments.Set(kept)
	ns.save()
}

func (ns *session) setThumb(path string, bm ui.ImageSource) {
	next := map[string]ui.ImageSource{}
	for k, v := range ns.thumbs.Peek() {
		next[k] = v
	}
	next[path] = bm
	ns.thumbs.Set(next)
}

func (ns *session) ensureThumb(path string) {
	if path == "" || ns.thumbReq[path] {
		return
	}
	if _, ok := ns.thumbs.Peek()[path]; ok {
		return
	}
	ns.thumbReq[path] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Base64 string `json:"base64"`
		}
		if err := ns.request(ctx, "attachment.get", map[string]any{"path": path}, &reply); err != nil {
			return
		}
		data, err := base64.StdEncoding.DecodeString(reply.Base64)
		if err != nil {
			return
		}
		bm, err := ui.DecodeBitmapScaled(data, 128)
		if err != nil {
			return
		}
		ns.dispatch(func() { ns.setThumb(path, bm) })
	}()
}

func (ns *session) handleDroppedFiles(files []string) {
	if ns.busyFlag {
		return
	}
	for _, path := range files {
		if info, err := os.Stat(path); err == nil && info.IsDir() {
			ns.takeFolder(path)
			return
		}
	}
	if len(files) > 0 {
		ns.attachPaths(files)
	}
}

func (ns *session) takeFolder(path string) {
	ns.repoTouched = true
	ns.clearError()
	ns.machine.Set("")
	ns.autoMachine.Set(false)
	ns.sandbox.Set(false)
	ns.engineThere.Set(false)
	ns.remotePick.Set(remotePickState{})
	ns.remoteBase.Set("")
	ns.ungrouped.Set(false)
	ns.toClones.Set(nil)
	ns.bases.Set(map[string]string{})
	ns.repoPicked.Set([]string{path})
	ns.repoQuery.Set("")
	ns.probeRepos([]string{path})
	ns.markDirty()
}
