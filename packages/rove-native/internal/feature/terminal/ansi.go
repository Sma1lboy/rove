package terminal

import (
	"bytes"
	"math"
	"strconv"
)

type oklab [3]float64

var cubeLevels = [6]uint8{0, 95, 135, 175, 215, 255}

func srgbLinear(c float64) float64 {
	s := c / 255
	if s <= 0.04045 {
		return s / 12.92
	}
	return math.Pow((s+0.055)/1.055, 2.4)
}

func srgbEncode(l float64) float64 {
	if l <= 0.0031308 {
		return l * 12.92
	}
	return 1.055*math.Pow(math.Max(l, 0), 1.0/2.4) - 0.055
}

func toOklab(r, g, b uint8) oklab {
	rl, gl, bl := srgbLinear(float64(r)), srgbLinear(float64(g)), srgbLinear(float64(b))
	l := math.Cbrt(0.4122214708*rl + 0.5363325363*gl + 0.0514459929*bl)
	m := math.Cbrt(0.2119034982*rl + 0.6806995451*gl + 0.1073969566*bl)
	s := math.Cbrt(0.0883024619*rl + 0.2817188376*gl + 0.6299787005*bl)
	return oklab{
		0.2104542553*l + 0.793617785*m - 0.0040720468*s,
		1.9779984951*l - 2.428592205*m + 0.4505937099*s,
		0.0259040371*l + 0.7827717662*m - 0.808675766*s,
	}
}

func linearOf(lab oklab) [3]float64 {
	l3 := math.Pow(lab[0]+0.3963377774*lab[1]+0.2158037573*lab[2], 3)
	m3 := math.Pow(lab[0]-0.1055613458*lab[1]-0.0638541728*lab[2], 3)
	s3 := math.Pow(lab[0]-0.0894841775*lab[1]-1.291485548*lab[2], 3)
	return [3]float64{
		4.0767416621*l3 - 3.3077115913*m3 + 0.2309699292*s3,
		-1.2684380046*l3 + 2.6097574011*m3 - 0.3413193965*s3,
		-0.0041960863*l3 - 0.7034186147*m3 + 1.707614701*s3,
	}
}

func fromOklab(lab oklab) [3]uint8 {
	var out [3]uint8
	for i, c := range linearOf(lab) {
		v := math.Round(math.Min(1, math.Max(0, srgbEncode(c))) * 255)
		if v < 0 {
			v = 0
		}
		if v > 255 {
			v = 255
		}
		out[i] = uint8(v)
	}
	return out
}

func parseHexRGB(s string) ([3]uint8, bool) {
	var out [3]uint8
	if len(s) != 7 || s[0] != '#' {
		return out, false
	}
	for i := range 3 {
		v, err := strconv.ParseUint(s[1+i*2:3+i*2], 16, 8)
		if err != nil {
			return out, false
		}
		out[i] = uint8(v)
	}
	return out, true
}

func oklabOf(c [3]uint8) oklab {
	return toOklab(c[0], c[1], c[2])
}

func displayable(lab oklab) bool {
	for _, c := range linearOf(lab) {
		if c < -0.002 || c > 1.002 {
			return false
		}
	}
	return true
}

func hexKeepingHue(l, a, b float64) [3]uint8 {
	k := 1.0
	for k > 0.05 && !displayable(oklab{l, a * k, b * k}) {
		k *= 0.92
	}
	return fromOklab(oklab{l, a * k, b * k})
}

func ramp(from, to, x float64) float64 {
	t := math.Min(1, math.Max(0, (x-from)/(to-from)))
	return t * t * (3 - 2*t)
}

func extendedAnsi(background, foreground string) ([240][3]uint8, bool) {
	var out [240][3]uint8
	bg, ok := parseHexRGB(background)
	if !ok {
		return out, false
	}
	fg, ok := parseHexRGB(foreground)
	if !ok {
		return out, false
	}
	paper := oklabOf(bg)
	ink := oklabOf(fg)
	light := paper[0] > ink[0]
	themed := func(t float64) float64 { return paper[0] + (ink[0]-paper[0])*t }
	for n := range 216 {
		lab := toOklab(cubeLevels[n/36], cubeLevels[n/6%6], cubeLevels[n%6])
		l, a, b := lab[0], lab[1], lab[2]
		keep := 0.0
		if light {
			keep = ramp(0.5, 0.7, l) * math.Min(1, math.Hypot(a, b)/0.06)
		}
		mapped := themed(l)
		tint1 := paper[1] + (ink[1]-paper[1])*l
		tint2 := paper[2] + (ink[2]-paper[2])*l
		out[n] = hexKeepingHue(mapped+(math.Min(l, paper[0]-0.33)-mapped)*keep, a+tint1, b+tint2)
	}
	for k := range 24 {
		t := float64(k+1) / 25
		out[216+k] = fromOklab(oklab{
			themed(t),
			paper[1] + (ink[1]-paper[1])*t,
			paper[2] + (ink[2]-paper[2])*t,
		})
	}
	return out, true
}

type ansiRewriter struct {
	pal   [240][3]uint8
	on    bool
	state int
	seq   []byte
}

func (r *ansiRewriter) setColors(fg, bg string) {
	pal, ok := extendedAnsi(bg, fg)
	r.on = ok
	if ok {
		r.pal = pal
	}
}

func (r *ansiRewriter) reset() {
	r.state = 0
	r.seq = r.seq[:0]
}

func (r *ansiRewriter) write(in []byte) []byte {
	if len(in) == 0 {
		return nil
	}
	out := make([]byte, 0, len(in)+16)
	i := 0
	for i < len(in) {
		switch r.state {
		case 0:
			j := bytes.IndexByte(in[i:], 0x1b)
			if j < 0 {
				out = append(out, in[i:]...)
				i = len(in)
				continue
			}
			out = append(out, in[i:i+j+1]...)
			i += j + 1
			r.state = 1
		case 1:
			b := in[i]
			i++
			if b == '[' {
				r.state = 2
				r.seq = r.seq[:0]
				continue
			}
			out = append(out, b)
			if b != 0x1b {
				r.state = 0
			}
		case 2:
			b := in[i]
			i++
			if b >= 0x40 && b <= 0x7e {
				if b == 'm' {
					out = r.emitSGR(out)
				} else {
					out = append(out, '[')
					out = append(out, r.seq...)
					out = append(out, b)
				}
				r.state = 0
				r.seq = r.seq[:0]
				continue
			}
			r.seq = append(r.seq, b)
			if len(r.seq) > 256 {
				out = append(out, '[')
				out = append(out, r.seq...)
				r.state = 0
				r.seq = r.seq[:0]
			}
		}
	}
	return out
}

func (r *ansiRewriter) emitSGR(out []byte) []byte {
	seq := r.seq
	rewrite := r.on && bytes.Contains(seq, []byte(";5;"))
	if !rewrite {
		out = append(out, '[')
		out = append(out, seq...)
		return append(out, 'm')
	}
	parts := bytes.Split(seq, []byte(";"))
	changed := false
	for i := 0; i+2 < len(parts); i++ {
		key := string(parts[i])
		if (key != "38" && key != "48" && key != "58") || string(parts[i+1]) != "5" {
			continue
		}
		n, err := strconv.Atoi(string(parts[i+2]))
		if err != nil || n < 16 || n > 255 {
			continue
		}
		changed = true
		break
	}
	if !changed {
		out = append(out, '[')
		out = append(out, seq...)
		return append(out, 'm')
	}
	var buf []byte
	first := true
	add := func(b []byte) {
		if !first {
			buf = append(buf, ';')
		}
		first = false
		buf = append(buf, b...)
	}
	for i := 0; i < len(parts); i++ {
		key := string(parts[i])
		if (key == "38" || key == "48" || key == "58") && i+2 < len(parts) && string(parts[i+1]) == "5" {
			if n, err := strconv.Atoi(string(parts[i+2])); err == nil && n >= 16 && n <= 255 {
				rgb := r.pal[n-16]
				add(parts[i])
				add([]byte("2"))
				add([]byte(strconv.Itoa(int(rgb[0]))))
				add([]byte(strconv.Itoa(int(rgb[1]))))
				add([]byte(strconv.Itoa(int(rgb[2]))))
				i += 2
				continue
			}
		}
		add(parts[i])
	}
	out = append(out, '[')
	out = append(out, buf...)
	return append(out, 'm')
}
