package files

import (
	"math"
	"strconv"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/editor"
	"rove-native/internal/theme"
)

// gutterShift is the room the unified view keeps on the left for the
// self-drawn old and new line-number columns, and the column width.
func (m *Model) gutterShift(b *docBlock) (shift, colW float32) {
	maxLine := 0
	for _, g := range b.gutter {
		if g.oldLine > maxLine {
			maxLine = g.oldLine
		}
		if g.newLine > maxLine {
			maxLine = g.newLine
		}
	}
	digits := len(strconv.Itoa(maxLine))
	if digits < 3 {
		digits = 3
	}
	charW := float32(0.602 * float64(m.monoSize()))
	colW = float32(digits)*charW + 10
	shift = 2*colW + 4
	return
}

type gutterCache struct {
	height  float64
	tops    []float32
	heights []float32
}

func (m *Model) drawGutter(p *ui.Painter, r ui.Rect, st *editor.DiffState, b *docBlock, cache *gutterCache, covered map[int]bool, shift, colW float32) {
	if len(b.gutter) == 0 {
		return
	}
	total := st.LineTop(editor.DiffNew, st.New.LineCount())
	if cache.height != total || len(cache.tops) != len(b.gutter) {
		tops := make([]float32, len(b.gutter))
		heights := make([]float32, len(b.gutter))
		lineH := float32(m.monoSize() * 1.4)
		for i, g := range b.gutter {
			if g.kind == '-' {
				tops[i] = float32(st.LineTop(editor.DiffOld, g.oldIdx))
			} else {
				tops[i] = float32(st.LineTop(editor.DiffNew, g.newIdx))
			}
			heights[i] = lineH
		}
		for i := range b.gutter {
			best := float32(0)
			for j := range b.gutter {
				if i == j || b.gutter[j].hunk != b.gutter[i].hunk || tops[j] <= tops[i] {
					continue
				}
				d := tops[j] - tops[i]
				if d > 0.01 && (best == 0 || d < best) {
					best = d
				}
			}
			if best > 0 {
				heights[i] = best
			}
		}
		cache.height = total
		cache.tops = tops
		cache.heights = heights
	}
	vis := p.Visible()
	y0 := vis.Y - r.Y
	y1 := vis.Y + vis.H - r.Y
	pal := m.app.Palette.Peek()
	addedLine, deletedLine := gutterTints(pal)
	numColor := func(kind byte) s.Color {
		switch kind {
		case '+':
			return pal.DiffAdded
		case '-':
			return pal.DiffRemoved
		}
		return pal.Muted
	}
	numStyle := s.Of(s.Font(theme.MonoFont), s.FontSize(m.monoSize()))
	lineH := float32(m.monoSize() * 1.4)
	oldRight := r.X + colW - 2
	newRight := r.X + 2*colW - 2
	for i, g := range b.gutter {
		top := cache.tops[i]
		h := cache.heights[i]
		if top+h < y0 || top > y1 {
			continue
		}
		y := r.Y + top
		if g.kind == '+' {
			p.Fill(ui.Rect{X: r.X, Y: y, W: r.W, H: h}, addedLine, 0)
		} else if g.kind == '-' {
			p.Fill(ui.Rect{X: r.X, Y: y, W: r.W, H: h}, deletedLine, 0)
		}
		if covered[i] {
			p.Fill(ui.Rect{X: r.X, Y: y, W: 2, H: h}, pal.Accent, 0)
		}
		col := numColor(g.kind)
		if g.oldLine > 0 {
			d := strconv.Itoa(g.oldLine)
			l := p.ShapeText(d, numStyle, 0)
			p.Text(l, oldRight-l.Width, y+(lineH-l.Height)/2, col)
		}
		if g.newLine > 0 {
			d := strconv.Itoa(g.newLine)
			l := p.ShapeText(d, numStyle, 0)
			p.Text(l, newRight-l.Width, y+(lineH-l.Height)/2, col)
		}
	}
}

func gutterTints(p theme.Palette) (addedLine, deletedLine s.Color) {
	line := float32(0.12)
	if p.Dark {
		line = 0.2
	}
	return mixLab(p.Paper, p.DiffAdded, line), mixLab(p.Paper, p.DiffRemoved, line)
}

func mixLab(a, b s.Color, t float32) s.Color {
	lin := func(c s.Color) (float64, float64, float64) {
		return toOklab(srgbDecode(float64(c.R)/255), srgbDecode(float64(c.G)/255), srgbDecode(float64(c.B)/255))
	}
	l1, a1, b1 := lin(a)
	l2, a2, b2 := lin(b)
	f := float64(t)
	r, g, bb := fromOklab(l1+(l2-l1)*f, a1+(a2-a1)*f, b1+(b2-b1)*f)
	enc := func(v float64) uint8 {
		v = srgbEncode(max(0, min(v, 1)))
		return uint8(v*255 + 0.5)
	}
	return s.RGBA(enc(r), enc(g), enc(bb), (float32(a.A)*(1-t)+float32(b.A)*t)/255)
}

func srgbDecode(v float64) float64 {
	if v <= 0.04045 {
		return v / 12.92
	}
	return math.Pow((v+0.055)/1.055, 2.4)
}

func srgbEncode(v float64) float64 {
	if v <= 0.0031308 {
		return 12.92 * v
	}
	return 1.055*math.Pow(v, 1/2.4) - 0.055
}

func toOklab(r, g, b float64) (float64, float64, float64) {
	l := 0.4122214708*r + 0.5363325363*g + 0.0514459929*b
	m := 0.2119034982*r + 0.6806995451*g + 0.1073969566*b
	s := 0.0883024619*r + 0.2817188376*g + 0.6299787005*b
	l_, m_, s_ := math.Cbrt(l), math.Cbrt(m), math.Cbrt(s)
	return 0.2104542553*l_ + 0.7936177850*m_ - 0.0040720468*s_,
		1.9779984951*l_ - 2.4285922050*m_ + 0.4505937099*s_,
		0.0259040371*l_ + 0.7827717662*m_ - 0.8086757660*s_
}

func fromOklab(L, a, b float64) (float64, float64, float64) {
	l_ := L + 0.3963377774*a + 0.2158037573*b
	m_ := L - 0.1055613458*a - 0.0638541728*b
	s_ := L - 0.0894841775*a - 1.2914855480*b
	l, m, s := l_*l_*l_, m_*m_*m_, s_*s_*s_
	return +4.0767416621*l - 3.3077115913*m + 0.2309699292*s,
		-1.2684380046*l + 2.6097574011*m - 0.3413193965*s,
		-0.0041960863*l - 0.7034186147*m + 1.7076147010*s
}
