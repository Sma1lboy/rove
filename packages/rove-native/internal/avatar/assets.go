package avatar

import (
	"bytes"
	"embed"
	"image"
	"math"
	"sync"

	"golang.org/x/image/webp"
)

//go:embed assets/*.webp
var assetFS embed.FS

type mips struct {
	once   sync.Once
	levels []*image.RGBA
}

var assetCache sync.Map

func asset(name string) *mips {
	v, _ := assetCache.LoadOrStore(name, &mips{})
	m := v.(*mips)
	m.once.Do(func() {
		data, err := assetFS.ReadFile("assets/" + name + ".webp")
		if err != nil {
			return
		}
		src, err := webp.Decode(bytes.NewReader(data))
		if err != nil {
			return
		}
		img := toRGBA(src)
		for img.Rect.Dx() > 1600 {
			img = half(img)
		}
		m.levels = []*image.RGBA{img}
		for img.Rect.Dx() > 24 && img.Rect.Dy() > 24 {
			img = half(img)
			m.levels = append(m.levels, img)
		}
	})
	return m
}

func (m *mips) level(ratio float64) *image.RGBA {
	if len(m.levels) == 0 {
		return nil
	}
	i := 0
	for ratio >= 2 && i+1 < len(m.levels) {
		ratio /= 2
		i++
	}
	return m.levels[i]
}

func clamp8(v int) uint8 {
	return uint8(min(max(v, 0), 255))
}

func toRGBA(src image.Image) *image.RGBA {
	b := src.Bounds()
	out := image.NewRGBA(image.Rect(0, 0, b.Dx(), b.Dy()))
	yuv, ok := src.(*image.NYCbCrA)
	if !ok {
		for y := range b.Dy() {
			for x := range b.Dx() {
				out.Set(x, y, src.At(b.Min.X+x, b.Min.Y+y))
			}
		}
		return out
	}
	for y := range b.Dy() {
		for x := range b.Dx() {
			yi := yuv.YOffset(b.Min.X+x, b.Min.Y+y)
			ci := yuv.COffset(b.Min.X+x, b.Min.Y+y)
			a := int(yuv.A[yuv.AOffset(b.Min.X+x, b.Min.Y+y)])
			l := 298 * (int(yuv.Y[yi]) - 16)
			u := int(yuv.Cb[ci]) - 128
			v := int(yuv.Cr[ci]) - 128
			r := clamp8((l + 409*v + 128) >> 8)
			g := clamp8((l - 100*u - 208*v + 128) >> 8)
			bl := clamp8((l + 516*u + 128) >> 8)
			o := y*out.Stride + x*4
			out.Pix[o] = uint8(int(r) * a / 255)
			out.Pix[o+1] = uint8(int(g) * a / 255)
			out.Pix[o+2] = uint8(int(bl) * a / 255)
			out.Pix[o+3] = uint8(a)
		}
	}
	return out
}

func half(src *image.RGBA) *image.RGBA {
	w, h := src.Rect.Dx()/2, src.Rect.Dy()/2
	out := image.NewRGBA(image.Rect(0, 0, w, h))
	for y := range h {
		a := src.Pix[2*y*src.Stride:]
		b := src.Pix[(2*y+1)*src.Stride:]
		o := out.Pix[y*out.Stride:]
		for x := range w {
			for c := range 4 {
				i := 8*x + c
				o[4*x+c] = uint8((int(a[i]) + int(a[i+4]) + int(b[i]) + int(b[i+4]) + 2) / 4)
			}
		}
	}
	return out
}

func bilinear(img *image.RGBA, x, y float64) (r, g, b, a float64) {
	w, h := img.Rect.Dx(), img.Rect.Dy()
	x -= 0.5
	y -= 0.5
	x0, y0 := int(math.Floor(x)), int(math.Floor(y))
	fx, fy := x-float64(x0), y-float64(y0)
	add := func(px, py int, k float64) {
		if px < 0 || py < 0 || px >= w || py >= h || k == 0 {
			return
		}
		i := py*img.Stride + px*4
		r += float64(img.Pix[i]) * k
		g += float64(img.Pix[i+1]) * k
		b += float64(img.Pix[i+2]) * k
		a += float64(img.Pix[i+3]) * k
	}
	add(x0, y0, (1-fx)*(1-fy))
	add(x0+1, y0, fx*(1-fy))
	add(x0, y0+1, (1-fx)*fy)
	add(x0+1, y0+1, fx*fy)
	return
}

type tintRamp [256][3]float64

func lin(c float64) float64 {
	if c <= 0.04045 {
		return c / 12.92
	}
	return math.Pow((c+0.055)/1.055, 2.4)
}

func gamma(c float64) float64 {
	if c <= 0.0031308 {
		return c * 12.92
	}
	return 1.055*math.Pow(c, 1/2.4) - 0.055
}

func rampFor(ink [3]uint8) *tintRamp {
	const midpoint, gam, sheen = 0.55, 0.6, 0.08
	var out tintRamp
	mid := lin(midpoint)
	for g := range 256 {
		k := math.Pow(lin(float64(g)/255)/mid, gam)
		hi := math.Max(0, (float64(g)/255-midpoint)/(1-midpoint))
		hi = sheen * hi * hi
		for c := range 3 {
			v := math.Min(1, lin(float64(ink[c])/255)*k)
			out[g][c] = gamma(v + (1-v)*hi)
		}
	}
	return &out
}

func tint(img *image.RGBA, ink [3]uint8) {
	ramp := rampFor(ink)
	for i := 0; i < len(img.Pix); i += 4 {
		a := int(img.Pix[i+3])
		if a == 0 {
			continue
		}
		g := min(int(img.Pix[i])*255/a, 255)
		for c := range 3 {
			img.Pix[i+c] = uint8(ramp[g][c]*float64(a) + 0.5)
		}
	}
}

func resample(m *mips, side int) *image.RGBA {
	out := image.NewRGBA(image.Rect(0, 0, side, side))
	if len(m.levels) == 0 || side <= 0 {
		return out
	}
	src := m.level(float64(m.levels[0].Rect.Dx()) / float64(side))
	k := float64(src.Rect.Dx()) / float64(side)
	for y := range side {
		for x := range side {
			r, g, b, a := bilinear(src, (float64(x)+0.5)*k, (float64(y)+0.5)*k)
			o := y*out.Stride + x*4
			out.Pix[o], out.Pix[o+1], out.Pix[o+2], out.Pix[o+3] = uint8(r+0.5), uint8(g+0.5), uint8(b+0.5), uint8(a+0.5)
		}
	}
	return out
}

type bodyKey struct {
	file   string
	ink    [3]uint8
	tinted bool
	side   int
}

var bodies = struct {
	sync.Mutex
	m map[bodyKey]*image.RGBA
}{m: map[bodyKey]*image.RGBA{}}

func bodyImage(k bodyKey) *image.RGBA {
	bodies.Lock()
	img := bodies.m[k]
	bodies.Unlock()
	if img != nil {
		return img
	}
	img = resample(asset(k.file), k.side)
	if k.tinted {
		tint(img, k.ink)
	}
	bodies.Lock()
	if len(bodies.m) >= 96 {
		clear(bodies.m)
	}
	bodies.m[k] = img
	bodies.Unlock()
	return img
}
