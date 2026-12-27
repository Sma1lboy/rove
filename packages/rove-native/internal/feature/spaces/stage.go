package spaces

import (
	"encoding/json"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"
)

const (
	typingQuiet = 3 * time.Second
	typingMost  = 30 * time.Second
	fadeFor     = 200 * time.Millisecond
)

// openSpace is one mounted space page: which version shows and which loads
// behind it, as rove-web's open-space.tsx and space-stage.ts. UI thread only.
type openSpace struct {
	m     *Model
	space string
	live  *liveSpace
	asks  *runAsks

	shown       int
	leaving     int
	next        int
	broken      map[int][]string
	unsupported string
	address     string
	typedAt     time.Time
	place       json.RawMessage
	waiting     *time.Timer
	fading      *time.Timer
	closed      bool
	unwatch     func()

	frames *ui.Signal[[]*frame]
	rev    *ui.Signal[int]
}

func (m *Model) mountSpace(space string) *openSpace {
	o := &openSpace{
		m: m, space: space, broken: map[int][]string{},
		frames: ui.NewSignalFunc([]*frame(nil), slices.Equal), rev: ui.NewSignal(0),
	}
	o.live = m.hold(space)
	o.asks = &runAsks{o: o}
	o.unwatch = o.live.watch(o.bump)
	m.opened[o] = true
	return o
}

func (o *openSpace) bump() { o.rev.Update(func(v int) int { return v + 1 }) }

func (o *openSpace) close() {
	if o.closed {
		return
	}
	o.closed = true
	delete(o.m.opened, o)
	stopTimer(o.waiting)
	stopTimer(o.fading)
	o.asks.cancel()
	for _, f := range o.frames.Peek() {
		f.close()
	}
	o.unwatch()
	o.m.release(o.live)
}

func (o *openSpace) nextVersion(info SpaceInfo) int {
	if _, bad := o.broken[info.Good]; o.shown == 0 && info.Good > 0 && info.Good != info.Version && !bad {
		return info.Good
	}
	if _, bad := o.broken[info.Version]; info.Version == o.shown || bad {
		return 0
	}
	return info.Version
}

func (o *openSpace) sync() {
	if o.closed {
		return
	}
	info, ok := o.m.spaceInfo(o.space)
	if !ok {
		return
	}
	next := o.nextVersion(info)
	if next != o.next {
		stopTimer(o.waiting)
		o.next = next
	}
	var want []int
	if o.unsupported == "" {
		for _, v := range []int{o.leaving, o.next, o.shown} {
			if v != 0 && !slices.Contains(want, v) {
				want = append(want, v)
			}
		}
	}
	have := o.frames.Peek()
	var frames []*frame
	for _, v := range want {
		i := slices.IndexFunc(have, func(f *frame) bool { return f.version == v })
		var f *frame
		if i >= 0 {
			f = have[i]
		} else if f = o.m.newFrame(o.live, v, v == o.shown, o.place, o.hooks(v)); f == nil {
			continue
		}
		f.see(v == o.shown)
		frames = append(frames, f)
	}
	o.frames.Set(frames)
	for _, f := range have {
		if !slices.Contains(frames, f) {
			f.close()
		}
	}
	o.bump()
}

func (o *openSpace) hooks(version int) frameHooks {
	return frameHooks{
		loaded: func(ok bool, errs []string) {
			spaceReport(o.m.app, o.space, version, ok, errs)
			if ok {
				o.swap(version, time.Now())
			} else {
				o.leaveOut(version, errs)
			}
		},
		unsupported: func(why string) {
			if o.shown == 0 {
				o.unsupported = why
				o.sync()
				return
			}
			key := "spaces.cut"
			if why == "old" {
				key = "spaces.tooOld"
			}
			o.leaveOut(version, []string{trPeek(key)})
		},
		open:   o.openTarget,
		run:    o.asks.run,
		typing: func() { o.typedAt = time.Now() },
		placed: func(place json.RawMessage) {
			if version == o.shown {
				o.place = place
			}
		},
	}
}

// swap shows version once nobody has typed for a moment.
func (o *openSpace) swap(version int, since time.Time) {
	if o.closed || o.next != version {
		return
	}
	var wait time.Duration
	if o.shown != 0 {
		wait = min(time.Until(o.typedAt.Add(typingQuiet)), time.Until(since.Add(typingMost)))
	}
	later := func(d time.Duration, fn func()) *time.Timer {
		return time.AfterFunc(d, func() { o.m.app.Post(fn) })
	}
	if wait > 0 {
		stopTimer(o.waiting)
		o.waiting = later(wait, func() { o.swap(version, since) })
		return
	}
	o.leaving, o.shown = o.shown, version
	stopTimer(o.fading)
	o.fading = later(fadeFor, func() {
		o.leaving = 0
		o.sync()
	})
	o.sync()
}

func (o *openSpace) leaveOut(version int, errs []string) {
	o.broken[version] = errs
	o.sync()
}

func (o *openSpace) retryBroken() {
	o.broken = map[int][]string{}
	o.sync()
}

func (o *openSpace) openTarget(target string) {
	if strings.HasPrefix(target, "https://") {
		if o.address == "" {
			o.address = target
			o.bump()
		}
		return
	}
	o.m.app.Page.Set("")
	o.m.app.Selected.Set(target)
}

func (o *openSpace) firstError(version int) (string, bool) {
	errs, ok := o.broken[version]
	if len(errs) == 0 {
		return "", ok
	}
	return errs[0], ok
}
