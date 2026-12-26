package composer

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"maps"
	"mime"
	"net/http"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func attachmentsArea(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		return len(sc.pendingSig.Get()) > 0 || len(h.Attachments()) > 0
	}, func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(8, 8, 4, 12), s.Gap(8), s.Align(s.Center), s.Wrap(true),
		).Children(func() {
			ui.For(h.Attachments, func(a feature.Attachment) string { return a.ID }, func(a feature.Attachment) {
				attachmentCard(app, sc, h, a)
			})
			ui.For(sc.pendingSig, func(p pendingAttachment) string { return p.Key }, func(p pendingAttachment) {
				pendingCard(app, sc, p)
			})
		})
	}, func() {})
}

func attachButton(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	hovered := ui.NewSignal(false)
	ui.Button("").Key("composer-attach").
		Label(func() string { return i18n.T("composer.attach") }).
		Tooltip(func() string { return i18n.T("composer.attach") }).
		KeepFocus().
		OnHover(hovered.Set).
		OnClick(func() {
			taskID := h.TaskID()
			if taskID == "" {
				return
			}
			go func() {
				paths, err := sc.pickFiles()
				if err != nil {
					sc.dispatch(func() { sc.toastError(i18n.T("composer.pickFilesFailed") + ": " + requestError(err)) })
					return
				}
				if len(paths) > 0 {
					sc.dispatch(func() { sc.attachPaths(h, taskID, paths) })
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
	taskID := h.TaskID()
	if taskID == "" || len(paths) == 0 {
		return
	}
	sc.attachPaths(h, taskID, paths)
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
	taskID := h.TaskID()
	if taskID == "" {
		return false
	}
	png, files := sc.clip()
	if len(files) > 0 {
		sc.attachPaths(h, taskID, files)
		return true
	}
	if len(png) > 0 {
		sc.attachImage(h, taskID, "pasted-image.png", png)
		return true
	}
	return false
}

func (sc *composerState) attachPaths(h feature.ComposerHandle, taskID string, paths []string) {
	for _, path := range paths {
		p := path
		key := sc.nextKey("pending-")
		name := filepath.Base(p)
		sc.addPending(taskID, key, name, nil)
		go func() {
			data, err := os.ReadFile(p)
			if err != nil {
				sc.dispatch(func() { sc.failUpload(taskID, key, err) })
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
				sc.dispatch(func() { sc.setPendingThumb(taskID, key, thumb) })
			}
			sc.uploadBytes(h, taskID, key, name, mimeType, data)
		}()
	}
}

func (sc *composerState) attachImage(h feature.ComposerHandle, taskID, name string, data []byte) {
	key := sc.nextKey("pending-")
	var thumb ui.ImageSource
	if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
		thumb = bm
	}
	sc.addPending(taskID, key, name, thumb)
	go func() {
		sc.uploadBytes(h, taskID, key, name, "image/png", data)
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

func (sc *composerState) uploadBytes(h feature.ComposerHandle, taskID, key, name, mimeType string, data []byte) {
	path, kind, err := sc.putAttachment(taskID, name, mimeType, data)
	sc.dispatch(func() {
		if err != nil {
			sc.failUpload(taskID, key, err)
			return
		}
		var thumb ui.ImageSource
		for _, p := range sc.pending[taskID] {
			if p.Key == key {
				thumb = p.Bitmap
				break
			}
		}
		if thumb != nil {
			sc.setThumb(path, thumb)
		}
		sc.removePending(taskID, key)
		h.AddAttachmentFor(taskID, feature.Attachment{Name: name, Path: path, Kind: kind})
		sc.sendAfterUpload(h, taskID)
	})
}

func (sc *composerState) putAttachment(taskID, name, mimeType string, data []byte) (string, string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	const partBytes = 1 << 20
	baseArgs := func() map[string]any {
		args := map[string]any{"name": name, "mime": mimeType}
		if taskID != "" {
			args["task"] = taskID
		}
		return args
	}
	kindOf := func(kind string) string {
		if kind == "" {
			return "file"
		}
		return kind
	}
	if len(data) <= partBytes {
		args := baseArgs()
		args["data"] = base64.StdEncoding.EncodeToString(data)
		var reply struct {
			Path string `json:"path"`
			Kind string `json:"kind"`
		}
		if err := sc.do(ctx, "attachment.put", args, &reply); err != nil {
			return "", "", err
		}
		return reply.Path, kindOf(reply.Kind), nil
	}
	upload := ""
	for offset := 0; offset < len(data); {
		end := min(offset+partBytes, len(data))
		args := baseArgs()
		args["offset"] = offset
		args["data"] = base64.StdEncoding.EncodeToString(data[offset:end])
		args["done"] = end == len(data)
		if upload != "" {
			args["upload"] = upload
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		if err := sc.do(ctx, "attachment.part", args, &reply); err != nil {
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

func (sc *composerState) addPending(taskID, key, name string, thumb ui.ImageSource) {
	sc.pending[taskID] = append(sc.pending[taskID], pendingAttachment{Key: key, Name: name, Bitmap: thumb})
	sc.publishPending(taskID)
}

func (sc *composerState) setPendingThumb(taskID, key string, thumb ui.ImageSource) {
	list := sc.pending[taskID]
	changed := false
	for i := range list {
		if list[i].Key == key && list[i].Bitmap != thumb {
			list[i].Bitmap = thumb
			changed = true
		}
	}
	if changed {
		sc.publishPending(taskID)
	}
}

func (sc *composerState) removePending(taskID, key string) {
	list := sc.pending[taskID]
	kept := list[:0]
	for _, p := range list {
		if p.Key != key {
			kept = append(kept, p)
		}
	}
	if len(kept) == 0 {
		delete(sc.pending, taskID)
	} else {
		sc.pending[taskID] = kept
	}
	sc.publishPending(taskID)
}

func (sc *composerState) publishPending(taskID string) {
	if sc.taskID == taskID {
		sc.pendingSig.Set(slices.Clone(sc.pending[taskID]))
	}
}

func (sc *composerState) failUpload(taskID, key string, err error) {
	name := ""
	for _, p := range sc.pending[taskID] {
		if p.Key == key {
			name = p.Name
			break
		}
	}
	sc.removePending(taskID, key)
	delete(sc.afterUpload, taskID)
	msg := i18n.T("composer.uploadFailed")
	if name != "" {
		msg += " · " + name
	}
	sc.toastError(msg + ": " + requestError(err))
}

func (sc *composerState) sendAfterUpload(h feature.ComposerHandle, taskID string) {
	if len(sc.pending[taskID]) > 0 {
		return
	}
	mode := sc.afterUpload[taskID]
	if mode == "" {
		return
	}
	delete(sc.afterUpload, taskID)
	if sc.app.Selected.Peek() != taskID || h.TaskID() != taskID {
		return
	}
	queued := mode == "queue"
	if queued || turnRunning(sc.app) {
		sc.refreshQueueSoon(taskID)
	}
	h.Send(queued)
}

func (sc *composerState) setThumb(path string, bm ui.ImageSource) {
	if path == "" || bm == nil {
		return
	}
	if cur, ok := sc.thumbs[path]; ok && cur == bm {
		return
	}
	next := maps.Clone(sc.thumbs)
	if next == nil {
		next = map[string]ui.ImageSource{}
	}
	next[path] = bm
	sc.thumbs = next
	sc.thumbsSig.Set(next)
}

func (sc *composerState) ensureThumb(taskID, path string) {
	if path == "" || sc.thumbReq[path] {
		return
	}
	if _, ok := sc.thumbs[path]; ok {
		return
	}
	sc.thumbReq[path] = true
	fail := func() {
		sc.dispatch(func() { delete(sc.thumbReq, path) })
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Base64 string `json:"base64"`
		}
		if err := sc.do(ctx, "attachment.get", map[string]any{"path": path, "taskId": taskID}, &reply); err != nil {
			fail()
			return
		}
		data, err := base64.StdEncoding.DecodeString(reply.Base64)
		if err != nil {
			fail()
			return
		}
		bm, err := ui.DecodeBitmapScaled(data, 128)
		if err != nil {
			fail()
			return
		}
		sc.dispatch(func() { sc.setThumb(path, bm) })
	}()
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
			s.Font(theme.MonoFont), s.FontSize(typeScale(app).Mono), s.SingleLine(true),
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

func pendingCard(app *state.App, sc *composerState, p pendingAttachment) {
	ui.Box().Key("composer-pending:"+p.Key).Label(p.Name).
		Tooltip(func() string { return p.Name + " · " + i18n.T("composer.uploading") }).
		Style(s.Width(56), s.Height(56), s.Opacity(0.5)).Children(func() {
		if p.Bitmap != nil {
			imageFace(func() ui.ImageSource { return p.Bitmap }, app)
		} else {
			fileFace(app, p.Name)
		}
	})
}

func attachmentCard(app *state.App, sc *composerState, h feature.ComposerHandle, a feature.Attachment) {
	if a.Kind == "image" {
		sc.ensureThumb(h.TaskID(), a.Path)
	}
	hovered := ui.NewSignal(false)
	focused := ui.NewSignal(false)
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
		boxButton(ui.Box().Key("composer-attachment-remove:"+a.ID).
			Label(fmt.Sprintf(i18n.T("composer.removeAttachment"), a.Name)).
			KeepFocus().
			OnFocus(focused.Set), func() { h.RemoveAttachment(a.ID) }).
			Style(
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
			icons.Icon("close").Style(
				s.Width(12), s.Height(12),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
	})
}
