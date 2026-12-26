package chat

import (
	"fmt"
	"math"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var dayNow = time.Now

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
		tick := ui.NewSignal(dayNow().Format("2006-01-02"))
		ui.OnFrame(func(ui.Frame) bool {
			d := dayNow().Format("2006-01-02")
			if tick.Peek() != d {
				tick.Set(d)
			}
			return true
		})
		ui.Row().Style(
			s.Width(s.Fill), s.Justify(s.Center), s.PaddingTop(8), s.PaddingBottom(4),
		).Children(func() {
			ui.Text(func() string {
				_ = tick.Get()
				at, ok := parseEntryTime(e.DayLabel.Get())
				if !ok {
					return ""
				}
				return dayLabelAt(at, dayNow())
			}).Style(
				s.FontSize(12), s.TextAlign(s.Center),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	}, func() {})
}
