package settings

import (
	"slices"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

type engineDrag struct{ id string }

type engineSlots struct {
	from, to int
	height   float32
}

var noDrag = engineSlots{from: -1}

func (es *engineState) position(id string) int {
	return slices.IndexFunc(es.enginesWhere(true), func(x engineInfo) bool { return x.ID == id })
}

func (es *engineState) dropList(card ui.Element) {
	slot := func(id string, at ui.Point) engineSlots {
		n := len(es.enginesWhere(true))
		r := card.Bounds()
		if n == 0 || r.H <= 0 {
			return noDrag
		}
		height := r.H / float32(n)
		return engineSlots{from: es.position(id), to: max(0, min(n-1, int((at.Y-r.Y)/height))), height: height}
	}
	card.OnDragMove(func(v engineDrag, at ui.Point) { es.slots.Set(slot(v.id, at)) }).
		OnDrop(func(v engineDrag, at ui.Point) {
			next := slot(v.id, at)
			es.slots.Set(noDrag)
			if next.from >= 0 {
				es.moveTo(v.id, next.to)
			}
		})
}

func (es *engineState) slide(col ui.Element, id string) {
	offset := func() float32 {
		d := es.slots.Get()
		at := es.position(id)
		switch {
		case d.from < 0 || at < 0:
			return 0
		case at == d.from:
			return float32(d.to-d.from) * d.height
		case at > d.from && at <= d.to:
			return -d.height
		case at < d.from && at >= d.to:
			return d.height
		}
		return 0
	}
	slid := ui.AnimateTo(offset, ui.Animation{Duration: 150 * time.Millisecond})
	col.Style(s.Position(s.Relative), s.Top(func() float32 {
		if es.slots.Get().from < 0 {
			return 0
		}
		return slid.Get()
	}))
}
