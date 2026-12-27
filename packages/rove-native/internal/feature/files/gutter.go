package files

import (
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
	l1, a1, b1 := theme.ToOklab(a)
	l2, a2, b2 := theme.ToOklab(b)
	f := float64(t)
	lin := theme.OklabLinear(l1+(l2-l1)*f, a1+(a2-a1)*f, b1+(b2-b1)*f)
	enc := func(v float64) uint8 {
		v = theme.SRGBEncode(max(0, min(v, 1)))
		return uint8(v*255 + 0.5)
	}
	return s.RGBA(enc(lin[0]), enc(lin[1]), enc(lin[2]), (float32(a.A)*(1-t)+float32(b.A)*t)/255)
}
