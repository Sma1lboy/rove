package settings

import (
	"bytes"
	"encoding/base64"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"os"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func engineIconView(app *state.App, es *engineState, e engineInfo, size float32) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		icon, ok := es.iconSet.Get()[e.ID]
		if ok && icon.Img != nil {
			img := icon.Img
			ui.Image(func() ui.ImageSource { return img }).Fit(ui.Contain).Style(
				s.Width(size), s.Height(size), s.NoShrink(true),
				s.Opacity(iconOpacity(e.Enabled)),
			)
			return
		}
		if ok && icon.SVG != nil {
			ui.Image(icon.SVG).Fit(ui.Contain).Style(
				s.Width(size), s.Height(size), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.Opacity(iconOpacity(e.Enabled)),
			)
			return
		}
		seed := strings.TrimSpace(e.Name)
		letter := "?"
		if seed != "" {
			letter = strings.ToUpper(string([]rune(seed)[0]))
		}
		letterSize := sz.Meta
		if size < 20 {
			letterSize = func() float32 { return size * 0.6 }
		}
		ui.Box().Style(
			s.Width(size), s.Height(size), s.Radius(size*0.22), s.BorderWidth(1.6),
			s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
			s.BorderColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Opacity(iconOpacity(e.Enabled)),
		).Children(func() {
			ui.Text(letter).Style(
				s.Font(theme.MonoFont), s.FontSize(letterSize), s.FontWeight(s.Bold),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}

func iconOpacity(enabled bool) float32 {
	if enabled {
		return 1
	}
	return 0.55
}

func iconDataURL(path string) (string, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	src, _, err := image.Decode(bytes.NewReader(raw))
	if err != nil {
		return "", err
	}
	const side = 64
	b := src.Bounds()
	longest := max(b.Dx(), b.Dy())
	w, h := max(1, b.Dx()*side/longest), max(1, b.Dy()*side/longest)
	out := image.NewRGBA(image.Rect(0, 0, side, side))
	for y := range h {
		y0, y1 := b.Min.Y+y*b.Dy()/h, b.Min.Y+max((y+1)*b.Dy()/h, y*b.Dy()/h+1)
		for x := range w {
			x0, x1 := b.Min.X+x*b.Dx()/w, b.Min.X+max((x+1)*b.Dx()/w, x*b.Dx()/w+1)
			var sum [4]uint64
			var n uint64
			for sy := y0; sy < y1; sy++ {
				for sx := x0; sx < x1; sx++ {
					r, g, bl, a := src.At(sx, sy).RGBA()
					sum[0], sum[1], sum[2], sum[3] = sum[0]+uint64(r), sum[1]+uint64(g), sum[2]+uint64(bl), sum[3]+uint64(a)
					n++
				}
			}
			i := out.PixOffset((side-w)/2+x, (side-h)/2+y)
			for c := range 4 {
				out.Pix[i+c] = uint8(sum[c] / n >> 8)
			}
		}
	}
	var buf bytes.Buffer
	if err := png.Encode(&buf, out); err != nil {
		return "", err
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(buf.Bytes()), nil
}

func (es *engineState) saveIcon(id, image string) {
	es.run("engine.setIcon", map[string]any{"id": id, "image": image}, func(errText string) {
		if errText == "" {
			go es.loadIcons()
		}
	})
}

func (es *engineState) pickIcon(id string) {
	go func() {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Filters: []mygo.FileFilter{{Name: "Images", Extensions: []string{"png", "jpg", "jpeg", "gif"}}}})
		if err != nil || len(paths) == 0 {
			return
		}
		url, err := iconDataURL(paths[0])
		es.app.Post(func() {
			if err != nil {
				es.toast(i18n.Peek("settings.engines.iconInvalid"))
				return
			}
			es.saveIcon(id, url)
		})
	}()
}
