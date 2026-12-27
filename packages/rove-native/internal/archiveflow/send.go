package archiveflow

import (
	"strconv"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type reply struct {
	Changed  []string `json:"changed"`
	Promoted []string `json:"promoted"`
}

type gone struct {
	id          string
	only, adopt []string
}

func (m *model) send(id string, o options) (reply, error) {
	args := map[string]any{"taskId": id, "archived": true}
	if o.force {
		args["force"] = true
	}
	if o.promote {
		args["promote"] = true
	}
	var res reply
	err := kit.Call(m.app, 30*time.Second, "task.archive", args, &res)
	return res, err
}

func (m *model) archiveOne(id, name string, o options, done func()) step {
	return func() (func(), error) {
		res, err := m.send(id, o)
		if err != nil {
			return nil, err
		}
		return func() {
			text := fill("archive.done", "title", name)
			if o.promote && res.Promoted == nil {
				kit.Toast(m.ctx, "", text)
			} else {
				m.offerUndo(text, []gone{{id: id, only: res.Changed, adopt: res.Promoted}}, m.app.Selected.Peek())
			}
			m.app.RefreshTasks()
			done()
		}, nil
	}
}

func (m *model) archiveMany(p plan, done func()) step {
	return func() (func(), error) {
		var sent []gone
		var failed []string
		for _, t := range p.roots {
			res, err := m.send(t.ID, options{})
			if err != nil {
				failed = append(failed, t.Name()+": "+kit.ErrorText(err))
				continue
			}
			sent = append(sent, gone{id: t.ID, only: res.Changed})
		}
		return func() {
			archived := map[string]bool{}
			for _, g := range sent {
				for id := range subtree(p.going, g.id) {
					archived[id] = true
				}
			}
			if n := len(archived); n > 0 {
				text := i18n.Peek("archive.archivedOne")
				if n > 1 {
					text = fill("archive.archivedMany", "count", strconv.Itoa(n))
				}
				m.offerUndo(text, sent, m.app.Selected.Peek())
			}
			m.app.RefreshTasks()
			done()
			kit.Toast(m.ctx, "error", strings.Join(failed, "\n"))
		}, nil
	}
}

func (m *model) offerUndo(text string, rows []gone, open string) {
	kit.ToastAction(m.ctx, "", text, i18n.Peek("archive.undo"), func() { m.undo(rows, open) })
}

func (m *model) undo(rows []gone, open string) {
	go func() {
		var failed []string
		for _, g := range rows {
			args := map[string]any{"taskId": g.id, "archived": false}
			if g.only != nil {
				args["only"] = g.only
			}
			if g.adopt != nil {
				args["adopt"] = g.adopt
			}
			if err := kit.Call(m.app, 30*time.Second, "task.archive", args, nil); err != nil {
				failed = append(failed, kit.ErrorText(err))
			}
		}
		m.app.Post(func() {
			if len(failed) > 0 {
				kit.Toast(m.ctx, "error", fill("archive.restoreFailed", "error", strings.Join(failed, "\n")))
			}
			m.app.RefreshTasks()
			for _, g := range rows {
				if g.id == open {
					m.app.Select(open)
					return
				}
				for _, id := range g.only {
					if id == open {
						m.app.Select(open)
						return
					}
				}
			}
		})
	}()
}
