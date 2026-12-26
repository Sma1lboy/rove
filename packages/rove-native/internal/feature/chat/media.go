package chat

import (
	"context"
	"encoding/base64"
	"fmt"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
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
	size int
}

var (
	mediaMu    sync.Mutex
	mediaCache = map[mediaKey]*ui.Signal[*mediaView]{}
)

func mediaSignal(m *Model, taskID, path string) *ui.Signal[*mediaView] {
	return mediaSignalSized(m, taskID, path, 320)
}

func mediaSignalSized(m *Model, taskID, path string, size int) *ui.Signal[*mediaView] {
	key := mediaKey{m: m, path: path, size: size}
	mediaMu.Lock()
	sig := mediaCache[key]
	if sig == nil {
		sig = ui.NewSignalFunc[*mediaView](nil, func(a, b *mediaView) bool { return a == b })
		mediaCache[key] = sig
	}
	mediaMu.Unlock()
	if sig.Peek() == nil {
		go m.loadMedia(taskID, path, size, sig)
	}
	return sig
}

func (m *Model) retryMedia(taskID, path string, size int) {
	key := mediaKey{m: m, path: path, size: size}
	mediaMu.Lock()
	sig := mediaCache[key]
	if sig == nil {
		sig = ui.NewSignalFunc[*mediaView](nil, func(a, b *mediaView) bool { return a == b })
		mediaCache[key] = sig
	}
	mediaMu.Unlock()
	sig.Set(nil)
	go m.loadMedia(taskID, path, size, sig)
}

func (m *Model) loadMedia(taskID, path string, size int, sig *ui.Signal[*mediaView]) {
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
	bmp, berr := ui.DecodeBitmapScaled(data, size)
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
				hovered := ui.NewSignal(false)
				ui.Box().Role(ui.RoleButton).Focusable().
					Label(func() string { return i18n.T("chat.viewImage") + ": " + a.Name }).
					Tooltip(func() string { return i18n.T("chat.viewImage") }).
					OnHover(hovered.Set).OnClick(func() { openGallery(m, a.Path) }).
					Style(
						s.MaxWidth(260), s.Radius(8), s.Overflow(s.Clip), s.Cursor(s.CursorPointer),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.BorderWidth(1), s.BorderColor(func() s.Color {
							if hovered.Get() {
								return app.Palette.Get().Accent
							}
							return app.Palette.Get().Line
						}),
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
				ui.Show(func() bool {
					v := sig.Get()
					return v != nil && v.failed
				}, func() {
					ui.Row().Style(
						s.MaxWidth(260), s.Height(34), s.Padding(0, 10), s.Gap(8), s.Radius(8), s.Align(s.Center),
						s.Background(func() s.Color { return app.Palette.Get().Inset }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					).Children(func() {
						ui.Text(i18n.T("chat.imageFailed")).Style(
							s.FontSize(metaSize(app)), s.Shrink(1),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						ui.Button(i18n.T("chat.retry")).Key("chat-image-retry:"+a.ID).
							Label(i18n.T("chat.retry")).OnClick(func() { m.retryMedia(taskID, a.Path, 320) }).
							Style(s.FontSize(metaSize(app)), s.Height(24), s.Padding(0, 8), s.Radius(6))
					})
				}, func() {
					fileChip(app, a)
				})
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

type gallerySlide struct {
	path   string
	name   string
	taskID string
}

type galleryState struct {
	open   *ui.Signal[bool]
	slides *ui.Signal[[]gallerySlide]
	index  *ui.Signal[int]
	zoomed *ui.Signal[bool]
}

var galleryMu sync.Mutex
var galleries = map[*Model]*galleryState{}

func galleryFor(m *Model) *galleryState {
	galleryMu.Lock()
	defer galleryMu.Unlock()
	g := galleries[m]
	if g == nil {
		g = &galleryState{
			open:   ui.NewSignal(false),
			slides: ui.NewSignalFunc([]gallerySlide(nil), nil),
			index:  ui.NewSignal(0),
			zoomed: ui.NewSignal(false),
		}
		galleries[m] = g
	}
	return g
}

func openGallery(m *Model, path string) {
	s := m.current()
	if s == nil {
		return
	}
	var slides []gallerySlide
	at := 0
	for _, e := range s.entries {
		for _, a := range e.Attachments {
			if a.Kind != "image" {
				continue
			}
			if a.Path == path {
				at = len(slides)
			}
			slides = append(slides, gallerySlide{path: a.Path, name: a.Name, taskID: s.id})
		}
	}
	if len(slides) == 0 {
		return
	}
	g := galleryFor(m)
	g.slides.Set(slides)
	g.index.Set(at)
	g.zoomed.Set(false)
	g.open.Set(true)
}

func mediaGallery(app *state.App, m *Model) {
	g := galleryFor(m)
	ui.Dialog(g.open, func(panel ui.Element) {
		panel.Key("chat-gallery").Label(func() string { return i18n.T("chat.gallery") }).Style(
			s.Width(s.Percent(92)), s.MaxWidth(1100), s.Height(s.Percent(88)), s.MaxHeight(820),
			s.Radius(14), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Paper }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { g.open.Set(false) })
		panel.Children(func() {
			slides := g.slides.Get()
			index := g.index.Get()
			if len(slides) == 0 {
				return
			}
			if index < 0 || index >= len(slides) {
				index = 0
			}
			cur := slides[index]
			ui.Row().Style(
				s.Width(s.Fill), s.Height(46), s.Padding(0, 12), s.Gap(8), s.Align(s.Center),
				s.BorderWidth(0, 0, 1, 0), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
			).Children(func() {
				ui.Text(cur.name).Style(
					s.FontSize(bodySize(app)), s.FontWeight(s.Medium), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				if len(slides) > 1 {
					ui.Text(fmt.Sprintf(i18n.T("chat.galleryAt"), index+1, len(slides))).Style(
						s.FontSize(metaSize(app)), s.NoShrink(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
				galleryButton(app, "chat-gallery-zoom", "zoom", i18n.T("chat.galleryZoom"), func() { g.zoomed.Set(!g.zoomed.Get()) })
				galleryButton(app, "chat-gallery-close", "close", i18n.T("chat.galleryClose"), func() { g.open.Set(false) })
			})
			ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill), s.Align(s.Center)).Children(func() {
				if len(slides) > 1 {
					galleryButton(app, "chat-gallery-prev", "chevron-left", i18n.T("chat.galleryPrev"), func() {
						g.index.Set((index - 1 + len(slides)) % len(slides))
					})
				}
				ui.Column().Style(s.Grow(1), s.MinHeight(0), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Overflow(s.Scroll)).Children(func() {
					galleryImage(app, m, cur, g.zoomed.Get())
				})
				if len(slides) > 1 {
					galleryButton(app, "chat-gallery-next", "chevron-right", i18n.T("chat.galleryNext"), func() {
						g.index.Set((index + 1) % len(slides))
					})
				}
			})
		})
	})
}

func galleryButton(app *state.App, key, iconName, label string, onClick func()) {
	hovered := ui.NewSignal(false)
	ui.Button("").Key(key).Label(label).Tooltip(label).OnHover(hovered.Set).OnClick(onClick).Style(
		s.Width(32), s.Height(32), s.Padding(0), s.Radius(999), s.NoShrink(true), s.BorderWidth(0),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).Children(func() {
		icons.Icon(iconName).Style(
			s.Width(16), s.Height(16),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
	})
}

func galleryImage(app *state.App, m *Model, slide gallerySlide, zoomed bool) {
	sig := mediaSignalSized(m, slide.taskID, slide.path, 1600)
	ui.Show(func() bool {
		v := sig.Get()
		return v != nil && v.src != nil && !v.failed
	}, func() {
		ui.Column().Style(
			s.Padding(16), s.Align(s.Center), s.Justify(s.Center), s.Grow(1),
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
				w := min(float32(960), v.width)
				if zoomed {
					w *= 2
				} else {
					w = min(w, 760)
				}
				h := w * v.height / v.width
				if !zoomed && h > 620 {
					h = 620
					w = h * v.width / v.height
				}
				return s.Of(s.Width(w), s.Height(h))
			}))
		})
	}, func() {
		ui.Show(func() bool {
			v := sig.Get()
			return v != nil && v.failed
		}, func() {
			ui.Column().Style(s.Gap(8), s.Align(s.Center), s.Justify(s.Center), s.Grow(1)).Children(func() {
				ui.Text(i18n.T("chat.imageFailed")).Style(
					s.FontSize(bodySize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Button(i18n.T("chat.retry")).Key("chat-gallery-retry").
					OnClick(func() { m.retryMedia(slide.taskID, slide.path, 1600) }).
					Style(s.Height(28), s.Padding(0, 12), s.Radius(8))
			})
		}, func() {
			ui.Column().Style(s.Gap(8), s.Align(s.Center), s.Justify(s.Center), s.Grow(1)).Children(func() {
				ui.Spinner()
				ui.Text(i18n.T("chat.loadingImage")).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		})
	})
}

func chatDialogs(app *state.App, m *Model) {
	mediaGallery(app, m)
	m.rewindDialog(app)
}
