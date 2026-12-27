package usage

import (
	"slices"
	"time"

	"rove-native/internal/i18n"
)

func (m *Model) TaskLabel(id string) (string, bool) {
	p := m.app.Payload.Peek()
	for _, t := range p.Tasks {
		if t.ID == id {
			return t.Label, true
		}
	}
	for _, t := range p.Archived {
		if t.ID == id {
			return t.Label, true
		}
	}
	return "", false
}

func unreadEngines(m *Model, readers []string) (unread, machines []string) {
	for _, t := range m.app.Payload.Peek().Tasks {
		if t.Machine != nil {
			if !slices.Contains(machines, t.Machine.Label) {
				machines = append(machines, t.Machine.Label)
			}
			continue
		}
		if t.Engine == nil {
			continue
		}
		id := t.Engine.Protocol
		if id == "" {
			id = t.Engine.ID
		}
		if id != "" && !slices.Contains(readers, id) && !slices.Contains(unread, id) {
			unread = append(unread, id)
		}
	}
	return unread, machines
}

func weekdayClock(at time.Time) string {
	if i18n.Current() == "zh" {
		return [...]string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}[at.Weekday()] + " " + at.Format("15:04")
	}
	return at.Format("Mon 15:04")
}
