package main

/*
#include "svg_image.h"
*/
import "C"

import (
	"bytes"
	"encoding/base64"
	"image"
	"image/png"
	"log"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unsafe"

	"github.com/egoist/mygo/ui"
	"golang.org/x/image/draw"
	"golang.org/x/image/webp"
)

type raster struct {
	src     string
	px      [2]int
	drawn   string
	drawing bool
}

var rasters = map[int]*node{}

func rasterFrame() {
	k := ctx.Scale().Peek()
	for _, n := range rasters {
		r := n.ras
		if r.drawing || !n.on || !n.el.Valid() {
			continue
		}
		b := n.el.Bounds()
		px := [2]int{int(math.Ceil(float64(b.W * k))), int(math.Ceil(float64(b.H * k)))}
		if px[0] <= 0 || px[1] <= 0 || px[0] > 4096 || r.drawn == r.src && r.px == px {
			continue
		}
		src := r.src
		r.drawing = true
		go func() {
			m := svgImage(src, px[0], px[1])
			win.Update(func() {
				r.drawing, r.drawn, r.px = false, src, px
				if m != nil {
					n.img.Set(m)
				}
			})
		}()
	}
}

var assetURL = regexp.MustCompile(`http://x/(assets/[\w.-]+)(?:#tint=([0-9a-fA-F]{6}))?`)

var alphaHex = regexp.MustCompile(`"(#[0-9a-fA-F]{6})[0-9a-fA-F]{2}"`)

func svgImage(src string, w, h int) ui.ImageSource {
	src = assetURL.ReplaceAllStringFunc(src, func(u string) string {
		m := assetURL.FindStringSubmatch(u)
		return asset(m[1], m[2], max(w, h)*2)
	})
	src = alphaHex.ReplaceAllString(src, `"$1"`)
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	p := C.CString(src)
	defer C.free(unsafe.Pointer(p))
	if C.svgDraw(p, C.long(len(src)), C.int(w), C.int(h), unsafe.Pointer(&out.Pix[0])) == 0 {
		log.Print("svg not drawn: ", src[:min(len(src), 200)])
		return nil
	}
	return ui.NewBitmap(out)
}

func asset(name, tint string, side int) string {
	f, err := os.Open(filepath.Join(os.Getenv("ROVE_MYGO_JS"), filepath.Clean(name)))
	if err != nil {
		log.Print(err)
		return ""
	}
	defer f.Close()
	m, err := webp.Decode(f)
	if err != nil {
		log.Print(name, ": ", err)
		return ""
	}
	b := m.Bounds()
	k := min(1, float64(side)/float64(max(b.Dx(), b.Dy())))
	dst := image.NewNRGBA(image.Rect(0, 0, max(1, int(float64(b.Dx())*k)), max(1, int(float64(b.Dy())*k))))
	draw.ApproxBiLinear.Scale(dst, dst.Rect, m, b, draw.Src, nil)
	if tint != "" {
		ramp := tintRamp(tint)
		for i := 0; i < len(dst.Pix); i += 4 {
			copy(dst.Pix[i:i+3], ramp[dst.Pix[i]][:])
		}
	}
	var out bytes.Buffer
	(&png.Encoder{CompressionLevel: png.BestSpeed}).Encode(&out, dst)
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(out.Bytes())
}

func tintRamp(hexed string) (out [256][3]uint8) {
	lin := func(c float64) float64 {
		if c <= 0.04045 {
			return c / 12.92
		}
		return math.Pow((c+0.055)/1.055, 2.4)
	}
	srgb := func(c float64) float64 {
		if c <= 0.0031308 {
			return c * 12.92
		}
		return 1.055*math.Pow(c, 1/2.4) - 0.055
	}
	c := hex("#" + strings.ToLower(hexed))
	for g := range out {
		v := float64(g) / 255
		k, hi := math.Pow(lin(v)/lin(0.55), 0.6), 0.08*math.Pow(max(0, (v-0.55)/0.45), 2)
		for i, x := range [3]uint8{c.R, c.G, c.B} {
			y := min(1, lin(float64(x)/255)*k)
			out[g][i] = uint8(srgb(y+(1-y)*hi)*255 + 0.5)
		}
	}
	return
}
