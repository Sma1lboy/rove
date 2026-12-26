package meter

import (
	"math"
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type Item struct {
	Name   string  `json:"name"`
	Tokens float64 `json:"tokens"`
}

type Row struct {
	Key       string   `json:"key"`
	Tokens    float64  `json:"tokens"`
	Share     *float64 `json:"share"`
	Label     string   `json:"label"`
	Items     []Item   `json:"items"`
	ItemCount *int     `json:"itemCount"`
	Deferred  bool     `json:"deferred"`
}

type Meter struct {
	Percent     *float64 `json:"percent"`
	Used        float64  `json:"used"`
	Window      *float64 `json:"window"`
	Rows        []Row    `json:"rows"`
	Approximate bool     `json:"approximate"`
	Estimated   bool     `json:"estimated"`
}

type Reply struct {
	Meter   *Meter `json:"meter"`
	Probing bool   `json:"probing"`
}

func Detailed(m *Meter) bool {
	if m == nil {
		return false
	}
	n := 0
	for _, r := range m.Rows {
		if r.Share != nil {
			n++
		}
	}
	return n > 1
}

func LosesBreakdown(next, kept *Meter) bool {
	return !Detailed(next) && Detailed(kept) && !(next != nil && next.Estimated)
}

func Share(m *Meter) float64 {
	if m == nil || m.Percent == nil {
		return 0
	}
	return math.Max(0, math.Min(100, *m.Percent))
}

// fixed1 is JavaScript's +v.toFixed(1): ties round up, trailing ".0" is dropped.
func fixed1(v float64) string {
	if v*4 == math.Trunc(v*4) && v*2 != math.Trunc(v*2) {
		v += 0.01
	}
	return strings.TrimSuffix(strconv.FormatFloat(v, 'f', 1, 64), ".0")
}

func TokensText(n float64) string {
	if n >= 1_000_000 {
		return fixed1(n/1_000_000) + "M"
	}
	if n >= 1000 {
		return fixed1(n/1000) + "k"
	}
	return strconv.FormatFloat(n, 'f', -1, 64)
}

func PercentText(n float64) string {
	if n > 0 && n < 0.1 {
		return "<0.1%"
	}
	if n < 10 {
		return fixed1(n) + "%"
	}
	return strconv.FormatFloat(math.Floor(n+0.5), 'f', 0, 64) + "%"
}

func strokeArc(p *ui.Painter, cx, cy, rad, width, from, sweep float32, color s.Color) {
	n := max(2, int(math.Ceil(math.Abs(float64(sweep))/(math.Pi/24))))
	pts := make([][2]float32, n+1)
	for i := 0; i <= n; i++ {
		a := float64(from + sweep*float32(i)/float32(n))
		pts[i] = [2]float32{cx + rad*float32(math.Cos(a)), cy + rad*float32(math.Sin(a))}
	}
	p.StrokePolyline(pts, width, color)
}

// DrawRing is rove-web's ContextWedge: an 18-unit ring scaled into r.
func DrawRing(p *ui.Painter, r ui.Rect, percent float64, tone s.Color) {
	unit := min(r.W, r.H) / 18
	cx, cy, rad, width := r.X+r.W/2, r.Y+r.H/2, 6.5*unit, 2.5*unit
	if rad <= 0 {
		return
	}
	share := float32(math.Max(0, math.Min(100, percent)))
	strokeArc(p, cx, cy, rad, width, -math.Pi/2, 2*math.Pi, tone.Alpha(0.25))
	if share > 0 {
		length := max(0.01, share/100*2*math.Pi*rad-width)
		strokeArc(p, cx, cy, rad, width, -math.Pi/2, length/rad, tone)
	}
}
