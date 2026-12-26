package chat

import (
	"fmt"
	"math"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var dayNow = time.Now
var daySetTimer = func(d time.Duration, fn func()) *time.Timer { return time.AfterFunc(d, fn) }

type dayClock struct {
	app   *state.App
	date  *ui.Signal[string]
	mu    sync.Mutex
	timer *time.Timer
	dead  bool
}

var dayClocks sync.Map

func dayClockFor(app *state.App) *dayClock {
	if v, ok := dayClocks.Load(app); ok {
		return v.(*dayClock)
	}
	dc := &dayClock{
		app:  app,
		date: ui.NewSignal(dayNow().Format("2006-01-02")),
	}
	actual, loaded := dayClocks.LoadOrStore(app, dc)
	if loaded {
		return actual.(*dayClock)
	}
	dc.arm()
	return dc
}

func nextLocalMidnight(now time.Time) time.Duration {
	y, m, d := now.Date()
	next := time.Date(y, m, d+1, 0, 0, 0, 0, now.Location())
	if !next.After(now) {
		next = time.Date(y, m, d+2, 0, 0, 0, 0, now.Location())
	}
	return next.Sub(now)
}

func (dc *dayClock) arm() {
	dc.mu.Lock()
	defer dc.mu.Unlock()
	if dc.dead {
		return
	}
	if dc.timer != nil {
		dc.timer.Stop()
	}
	dc.timer = daySetTimer(nextLocalMidnight(dayNow()), func() {
		dc.app.Post(func() {
			dc.sync()
			dc.arm()
		})
	})
}

func (dc *dayClock) sync() {
	date := dayNow().Format("2006-01-02")
	if dc.date.Peek() != date {
		dc.date.Set(date)
	}
}

func (dc *dayClock) touch() {
	dc.sync()
	dc.arm()
}

func checkDayClock(app *state.App) {
	if v, ok := dayClocks.Load(app); ok {
		v.(*dayClock).touch()
	}
}

func parseEntryTime(raw string) (time.Time, bool) {
	if raw == "" {
		return time.Time{}, false
	}
	ts, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		ts, err = time.Parse(time.RFC3339, raw)
	}
	if err != nil {
		return time.Time{}, false
	}
	return ts, true
}

func dayLabelAt(at, now time.Time) string {
	at = at.In(now.Location())
	y, m, d := now.Date()
	nowStart := time.Date(y, m, d, 0, 0, 0, 0, now.Location())
	y, m, d = at.Date()
	atStart := time.Date(y, m, d, 0, 0, 0, 0, at.Location())
	days := int(math.Round(nowStart.Sub(atStart).Hours() / 24))
	clock := fmt.Sprintf("%02d:%02d", at.Hour(), at.Minute())
	switch days {
	case 0:
		return fmt.Sprintf(i18n.T("chat.today"), clock)
	case 1:
		return fmt.Sprintf(i18n.T("chat.yesterday"), clock)
	}
	date := fmt.Sprintf(i18n.T("chat.monthDay"), int(at.Month()), at.Day())
	if i18n.Current() == "en" {
		date = at.Format("Jan 2")
	}
	return fmt.Sprintf(i18n.T("chat.dayAt"), date, clock)
}

func updateDayLabels(list []*Entry) {
	var prev time.Time
	prevOK := false
	for i, e := range list {
		at, ok := parseEntryTime(e.Timestamp)
		marker := ""
		if ok && e.Role != "system" && (i == 0 || (prevOK && at.Sub(prev) > 30*time.Minute)) {
			marker = e.Timestamp
		}
		if e.DayLabel != nil && e.DayLabel.Peek() != marker {
			e.DayLabel.Set(marker)
		}
		prev, prevOK = at, ok
	}
}

func dayDivider(app *state.App, e *Entry) {
	ui.Show(func() bool { return selectedChatsAsBot(app) && e.DayLabel.Get() != "" }, func() {
		dc := dayClockFor(app)
		ui.Row().Style(
			s.Width(s.Fill), s.Justify(s.Center), s.PaddingTop(8), s.PaddingBottom(21),
		).Children(func() {
			ui.Text(func() string {
				_ = dc.date.Get()
				at, ok := parseEntryTime(e.DayLabel.Get())
				if !ok {
					return ""
				}
				return dayLabelAt(at, dayNow())
			}).Style(
				s.FontSize(metaSize(app)), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	}, func() {})
}
