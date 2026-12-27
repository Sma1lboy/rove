package meter

import (
	"math"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/theme"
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

// CostItem is one thing loaded before the conversation; Path is set when it
// is a file that can be opened.
type CostItem struct {
	Name   string  `json:"name"`
	Tokens float64 `json:"tokens"`
	Path   string  `json:"path"`
}

type Cost struct {
	CostItem
	Kind  string     `json:"kind"` // file, mcp, skills, agents
	Count *int       `json:"count"`
	Items []CostItem `json:"items"`
}

type Meter struct {
	Percent     *float64 `json:"percent"`
	Used        float64  `json:"used"`
	Window      *float64 `json:"window"`
	Rows        []Row    `json:"rows"`
	Costs       []Cost   `json:"costs"`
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
	return !Detailed(next) && Detailed(kept) && !(next != nil && kept.Estimated)
}

func Share(m *Meter) float64 {
	if m == nil || m.Percent == nil {
		return 0
	}
	return math.Max(0, math.Min(100, *m.Percent))
}

// Tone is the colour of a reading that nears the window's end, else base.
func Tone(pal theme.Palette, percent float64, base s.Color) s.Color {
	switch {
	case percent >= 90:
		return pal.Error
	case percent >= 70:
		return pal.Warning
	}
	return base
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
