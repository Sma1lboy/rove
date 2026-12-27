package settings

import (
	"bytes"
	"encoding/base64"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"os"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	_ "golang.org/x/image/bmp"
	_ "golang.org/x/image/webp"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func engineIconView(app *state.App, es *engineState, e engineInfo, size float32) {
	ui.Dynamic(func() {
		icon := es.iconSet.Get()[e.ID]
		ui.Box().Style(s.NoShrink(true), s.Opacity(iconOpacity(e.Enabled))).Children(func() {
			kit.EngineMark(app, icon, e.Name, e.ID, size)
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
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Filters: []mygo.FileFilter{{Name: "Images", Extensions: []string{"png", "jpg", "jpeg", "gif", "webp", "bmp"}}}})
		if err != nil || len(paths) == 0 {
			return
		}
		url, err := iconDataURL(paths[0])
		es.app.Post(func() {
			if err != nil {
				kit.Toast(es.ctx, "error", i18n.Peek("settings.engines.iconInvalid"))
				return
			}
			es.saveIcon(id, url)
		})
	}()
}
