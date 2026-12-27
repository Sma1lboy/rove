package terminal

import (
	"bytes"
	"math"
	"strconv"

	s "github.com/egoist/mygo/style"

	"rove-native/internal/theme"
)

var cubeLevels = [6]uint8{0, 95, 135, 175, 215, 255}

func rgbBytes(c s.Color) [3]uint8 { return [3]uint8{c.R, c.G, c.B} }

func displayable(l, a, b float64) bool {
	for _, c := range theme.OklabLinear(l, a, b) {
		if c < -0.002 || c > 1.002 {
			return false
		}
	}
	return true
}

func hexKeepingHue(l, a, b float64) [3]uint8 {
	k := 1.0
	for k > 0.05 && !displayable(l, a*k, b*k) {
		k *= 0.92
	}
	return rgbBytes(theme.FromOklab(l, a*k, b*k))
}

func ramp(from, to, x float64) float64 {
	t := math.Min(1, math.Max(0, (x-from)/(to-from)))
	return t * t * (3 - 2*t)
}

func extendedAnsi(background, foreground string) ([240][3]uint8, bool) {
	var out [240][3]uint8
	bg, err := s.ParseHex(background)
	if err != nil {
		return out, false
	}
	fg, err := s.ParseHex(foreground)
	if err != nil {
		return out, false
	}
	pL, pA, pB := theme.ToOklab(bg)
	iL, iA, iB := theme.ToOklab(fg)
	light := pL > iL
	themed := func(t float64) float64 { return pL + (iL-pL)*t }
	for n := range 216 {
		l, a, b := theme.ToOklab(s.RGB(cubeLevels[n/36], cubeLevels[n/6%6], cubeLevels[n%6]))
		keep := 0.0
		if light {
			keep = ramp(0.5, 0.7, l) * math.Min(1, math.Hypot(a, b)/0.06)
		}
		mapped := themed(l)
		tint1 := pA + (iA-pA)*l
		tint2 := pB + (iB-pB)*l
		out[n] = hexKeepingHue(mapped+(math.Min(l, pL-0.33)-mapped)*keep, a+tint1, b+tint2)
	}
	for k := range 24 {
		t := float64(k+1) / 25
		out[216+k] = rgbBytes(theme.FromOklab(themed(t), pA+(iA-pA)*t, pB+(iB-pB)*t))
	}
	return out, true
}

type ansiRewriter struct {
	pal   [240][3]uint8
	on    bool
	used  bool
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
	r.used = true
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
