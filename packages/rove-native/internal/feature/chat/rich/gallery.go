package rich

import (
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
)

const maxZoom = 4

type galleryState struct {
	open   *ui.Signal[bool]
	taskID string
	slides []feature.Attachment
	index  *ui.Signal[int]
	zoom   *ui.Signal[float32]
	pan    *ui.Signal[ui.Point]
}

func newGallery() galleryState {
	return galleryState{open: ui.NewSignal(false), index: ui.NewSignal(0), zoom: ui.NewSignal[float32](1), pan: ui.NewSignal(ui.Point{})}
}

func (v *View) openGallery(taskID, path string) {
	g := &v.gallery
	g.taskID, g.slides = taskID, nil
	at := -1
	var all []feature.Attachment
	if v.env.Slides != nil {
		all = v.env.Slides(taskID)
	}
	for _, a := range all {
		// A web picture the owner has not loaded is not fetched by paging.
		if a.Kind != "image" || remote(a.Path) && !v.allowed[a.Path] {
			continue
		}
		if a.Path == path && at < 0 {
			at = len(g.slides)
		}
		g.slides = append(g.slides, a)
	}
	if at < 0 {
		g.slides, at = []feature.Attachment{{Path: path, Kind: "image"}}, 0
	}
	g.index.Set(at)
	v.zoomTo(1)
	g.open.Set(true)
}

func (v *View) zoomTo(z float32) {
	z = max(1, min(maxZoom, z))
	v.gallery.zoom.Set(z)
	if z == 1 {
		v.gallery.pan.Set(ui.Point{})
	}
}

func (v *View) turnPage(by int) {
	g := &v.gallery
	if next := g.index.Peek() + by; next >= 0 && next < len(g.slides) {
		g.index.Set(next)
		v.zoomTo(1)
	}
}

// Dialogs draws the image viewer; call it once per window.
func (v *View) Dialogs() {
	g := &v.gallery
	ui.DialogBase(g.open, func(backdrop, panel ui.Element) {
		backdrop.Style(s.Background(s.RGBA(10, 10, 9, 0.62)))
		panel.Key("chat-gallery").Label(label("rich.gallery")).Style(s.Width(s.Fill), s.Height(s.Fill))
		panel.OverlayShortcut(0, ui.KeyLeft, func() { v.turnPage(-1) })
		panel.OverlayShortcut(0, ui.KeyRight, func() { v.turnPage(1) })
		window := ui.Current().Size()
		panel.Children(func() {
			ui.Dynamic(func() {
				if len(g.slides) == 0 {
					return
				}
				v.slide(min(g.index.Get(), len(g.slides)-1), window)
			})
		})
	})
}

func (v *View) slide(index int, window ui.Reader[ui.Size]) {
	g := &v.gallery
	key := mediaKey{g.taskID, g.slides[index].Path, fullSide}
	sig := v.picture(key.taskID, key.path, key.side)
	var from ui.Point
	dragging := false
	stage := ui.Column().Style(s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Center), s.Justify(s.Center), s.Overflow(s.Clip))
	// A press on the scrim, not on the picture, closes.
	stage.OnClick(func() { g.open.Set(false) })
	stage.OnScroll(func(e ui.ScrollEvent) bool {
		v.zoomTo(g.zoom.Peek() * (1 - e.DY/200))
		return true
	})
	stage.OnPinch(func(p ui.Pinch) { v.zoomTo(g.zoom.Peek() * p.Scale) })
	stage.Children(func() {
		ui.Dynamic(func() {
			m := sig.Get()
			switch {
			case m.failed:
				ui.Column().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
					ui.Text(label("rich.imageFailed")).Style(s.FontSize(v.size().Body), s.TextColor(s.RGB(255, 255, 255)))
					v.button(buttonProps{key: "chat-gallery-retry", label: label("rich.retry"), onClick: func() { v.retry(key) }})
				})
			case m.src == nil:
				ui.Spinner()
			default:
				ui.Image(m.src).Fit(ui.Contain).Label(g.slides[index].Name).Style(s.NoShrink(true), s.Dynamic(func() s.Attr {
					win, z, pan := window.Get(), g.zoom.Get(), g.pan.Get()
					fit := min(1, (win.Width-128)/m.w, (win.Height-112)/m.h)
					return s.Of(s.Width(m.w*fit*z), s.Height(m.h*fit*z), s.Translate(pan.X, pan.Y), s.Cursor(s.CursorGrab))
				})).OnClick(func() {}).OnPointer(func(e ui.PointerEvent) {
					switch e.Kind {
					case ui.PointerPress:
						now := g.pan.Peek()
						from, dragging = ui.Point{X: e.Window.X - now.X, Y: e.Window.Y - now.Y}, g.zoom.Peek() > 1
					case ui.PointerMove:
						if dragging {
							g.pan.Set(ui.Point{X: e.Window.X - from.X, Y: e.Window.Y - from.Y})
						}
					default:
						dragging = false
					}
				})
			}
		})
	})
	if n := len(g.slides); n > 1 {
		ui.Text(func() string {
			return fill("rich.galleryAt", "index", strconv.Itoa(index+1), "total", strconv.Itoa(n))
		}).Style(s.Position(s.Absolute), s.Left(16), s.Top(16), s.FontSize(v.size().Meta), s.TextColor(s.RGB(255, 255, 255)))
		if index > 0 {
			v.galleryButton("chat-gallery-prev", "chevron-left", "rich.galleryPrev", func() { v.turnPage(-1) },
				s.Left(12), s.Top(s.Percent(46)))
		}
		if index < n-1 {
			v.galleryButton("chat-gallery-next", "chevron-right", "rich.galleryNext", func() { v.turnPage(1) },
				s.Right(12), s.Top(s.Percent(46)))
		}
	}
	ui.Row().Style(s.Position(s.Absolute), s.Right(12), s.Top(12), s.Gap(4)).Children(func() {
		v.galleryButton("chat-gallery-zoom-in", "add", "rich.galleryZoomIn", func() { v.zoomTo(g.zoom.Peek() * 1.5) })
		v.galleryButton("chat-gallery-zoom-out", "minus", "rich.galleryZoomOut", func() { v.zoomTo(g.zoom.Peek() / 1.5) })
		v.galleryButton("chat-gallery-close", "close", "rich.galleryClose", func() { g.open.Set(false) })
	})
}

func (v *View) galleryButton(key, name, text string, onClick func(), place ...s.Attr) {
	hovered := ui.NewSignal(false)
	read := func() string { return i18n.T(text) }
	b := ui.Button("").Key(key).Label(read).Tooltip(read).OnHover(hovered.Set).OnClick(onClick).Style(
		s.Width(36), s.Height(36), s.Padding(0), s.Radius(999), s.NoShrink(true), s.BorderWidth(0),
		s.Align(s.Center), s.Justify(s.Center),
		s.Background(func() s.Color {
			if hovered.Get() {
				return s.RGBA(255, 255, 255, 0.22)
			}
			return s.RGBA(10, 10, 9, 0.45)
		}),
	)
	if len(place) > 0 {
		b.Style(s.Position(s.Absolute), s.Of(place...))
	}
	b.Children(func() {
		icons.Icon(name).Style(s.Width(18), s.Height(18), s.TextColor(s.RGB(255, 255, 255)))
	})
}
