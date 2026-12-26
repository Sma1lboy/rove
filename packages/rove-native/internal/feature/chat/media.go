package chat

import (
	"context"
	"encoding/base64"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var mediaRefRe = regexp.MustCompile(`(?m)^(images|pdf|files)\[(\d+)\]: (\/.+)\n?`)

func splitMediaRefs(text string) (string, []feature.Attachment) {
	if !strings.Contains(text, "[") {
		return text, nil
	}
	var files []feature.Attachment
	clean := mediaRefRe.ReplaceAllStringFunc(text, func(match string) string {
		sub := mediaRefRe.FindStringSubmatch(match)
		if len(sub) < 4 {
			return match
		}
		kind := "file"
		switch sub[1] {
		case "images":
			kind = "image"
		case "pdf":
			kind = "pdf"
		}
		path := strings.TrimSpace(sub[3])
		files = append(files, feature.Attachment{
			ID:   kind + ":" + path,
			Name: filepath.Base(path),
			Path: path,
			Kind: kind,
		})
		return ""
	})
	if len(files) == 0 {
		return text, nil
	}
	return strings.TrimSpace(clean), files
}

type mediaReply struct {
	Base64 string `json:"base64"`
}

type mediaView struct {
	src    ui.ImageSource
	width  float32
	height float32
	failed bool
}

type mediaKey struct {
	m    *Model
	path string
}

var (
	mediaMu    sync.Mutex
	mediaCache = map[mediaKey]*ui.Signal[*mediaView]{}
)

func mediaSignal(m *Model, taskID, path string) *ui.Signal[*mediaView] {
	key := mediaKey{m: m, path: path}
	mediaMu.Lock()
	sig := mediaCache[key]
	if sig == nil {
		sig = ui.NewSignalFunc[*mediaView](nil, func(a, b *mediaView) bool { return a == b })
		mediaCache[key] = sig
	}
	mediaMu.Unlock()
	if sig.Peek() == nil {
		go m.loadMedia(taskID, path, sig)
	}
	return sig
}

func (m *Model) loadMedia(taskID, path string, sig *ui.Signal[*mediaView]) {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply mediaReply
	var err error
	if strings.Contains(path, "/.rove/attachments/") {
		err = m.do(ctx, "attachment.get", map[string]any{"path": path, "taskId": taskID}, &reply)
	} else {
		err = m.do(ctx, "file.read", map[string]any{"taskId": taskID, "path": path}, &reply)
	}
	if err != nil || reply.Base64 == "" {
		m.setMedia(sig, &mediaView{failed: true})
		return
	}
	data, derr := base64.StdEncoding.DecodeString(reply.Base64)
	if derr != nil {
		m.setMedia(sig, &mediaView{failed: true})
		return
	}
	bmp, berr := ui.DecodeBitmapScaled(data, 320)
	if berr != nil {
		m.setMedia(sig, &mediaView{failed: true})
		return
	}
	w, h := ui.ImageSize(bmp)
	if w <= 0 || h <= 0 {
		m.setMedia(sig, &mediaView{failed: true})
		return
	}
	m.setMedia(sig, &mediaView{src: bmp, width: float32(w), height: float32(h)})
}

func (m *Model) setMedia(sig *ui.Signal[*mediaView], v *mediaView) {
	if m.post != nil {
		m.post(func() { sig.Set(v) })
		return
	}
	m.app.Post(func() { sig.Set(v) })
}

func attachmentPreviews(app *state.App, m *Model, e *Entry, right bool) {
	ui.Show(func() bool { return len(e.Attachments) > 0 }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true)).Children(func() {
			if right {
				ui.Box().Style(s.Grow(1))
			}
			taskID := m.taskID
			if s := m.current(); s != nil {
				taskID = s.id
			}
			for _, a := range e.Attachments {
				att := a
				attachmentPreview(app, m, taskID, att)
			}
		})
	}, func() {})
}

func attachmentPreview(app *state.App, m *Model, taskID string, a feature.Attachment) {
	ui.Column().Key("chat-attachment:" + a.ID).Label(a.Name).Children(func() {
		if a.Kind == "image" {
			sig := mediaSignal(m, taskID, a.Path)
			ui.Show(func() bool {
				v := sig.Get()
				return v != nil && v.src != nil && !v.failed
			}, func() {
				ui.Box().Style(
					s.MaxWidth(260), s.Radius(8), s.Overflow(s.Clip),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					ui.Image(func() ui.ImageSource {
						if v := sig.Get(); v != nil {
							return v.src
						}
						return nil
					}).Fit(ui.Contain).Style(s.Dynamic(func() s.Attr {
						v := sig.Get()
						if v == nil || v.width <= 0 || v.height <= 0 {
							return s.Attr{}
						}
						w := min(float32(260), v.width)
						return s.Of(s.Width(w), s.Height(w*v.height/v.width), s.AspectRatio(v.width/v.height))
					}))
				})
			}, func() {
				fileChip(app, a)
			})
			return
		}
		fileChip(app, a)
	})
}

func fileChip(app *state.App, a feature.Attachment) {
	ui.Row().Style(
		s.Height(34), s.MaxWidth(260), s.Padding(0, 10), s.Gap(6), s.Radius(8), s.Align(s.Center),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ui.Text(fileGlyph(a.Name)).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.FontWeight(s.Semibold),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Text(a.Name).Style(
			s.FontSize(metaSize(app)), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func fileGlyph(name string) string {
	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(name)), ".")
	if ext == "" {
		return "FILE"
	}
	if len(ext) > 4 {
		ext = ext[:4]
	}
	return strings.ToUpper(ext)
}
