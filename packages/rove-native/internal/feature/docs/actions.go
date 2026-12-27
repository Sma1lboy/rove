package docs

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/kit"
	"rove-native/internal/textdoc"
)

func withExtension(name string) string {
	name = strings.TrimSpace(name)
	if name == "" {
		return ""
	}
	if !strings.HasSuffix(strings.ToLower(name), ".md") {
		name += ".md"
	}
	return name
}

func nameFromPath(path string) string {
	path = strings.TrimSpace(path)
	if path == "" {
		return ""
	}
	if i := strings.LastIndexAny(path, "/\\"); i >= 0 {
		path = path[i+1:]
	}
	if path == "" {
		return ""
	}
	if i := strings.LastIndexByte(path, '.'); i > 0 {
		path = path[:i]
	}
	return withExtension(path)
}

func (m *Model) canActNow(taskID, name string) bool {
	for _, id := range m.sameProject(taskID) {
		key := m.docKey(id, name)
		e := m.docs[key]
		var st textdoc.State
		if e != nil {
			st = e.td.State.Peek()
		}
		why := ""
		switch {
		case st.Phase == textdoc.PhaseReady && st.Conflict != nil:
			why = "docs.settleFirst"
		case st.Phase == textdoc.PhaseReady && e.td.Unsaved():
			why = "docs.openFirst"
		case (e == nil || st.Phase != textdoc.PhaseReady) && m.drafts.Has("doc:"+key):
			why = "docs.openFirst"
		}
		if why != "" {
			m.notify(trPeek(why))
			return false
		}
	}
	return true
}

func (m *Model) sameProject(taskID string) []string {
	ids := []string{taskID}
	rows := m.app.Tasks.Peek()
	for _, own := range rows {
		if own.ID != taskID || own.RepoID == "" {
			continue
		}
		for _, row := range rows {
			if row.ID != taskID && row.RepoID == own.RepoID {
				ids = append(ids, row.ID)
			}
		}
	}
	return ids
}

func (m *Model) openNewDialog(taskID string) {
	m.newTask = taskID
	m.newName.Set("")
	m.newErr.Set("")
	m.newBusy.Set(false)
	m.newOpen.Set(true)
}

func (m *Model) submitNew() {
	taskID := m.newTask
	name := withExtension(m.newName.Peek())
	if name == "" || m.newBusy.Peek() {
		return
	}
	m.newBusy.Set(true)
	m.newErr.Set("")
	go func() {
		var made struct {
			Name string `json:"name"`
			Path string `json:"path"`
		}
		err := kit.Call(m.app, callTimeout, "doc.create", map[string]any{"taskId": taskID, "name": name}, &made)
		m.app.Post(func() {
			m.newBusy.Set(false)
			if err != nil {
				m.newErr.Set(docErrorText(err))
				return
			}
			out := made.Name
			if out == "" {
				out = name
			}
			m.newOpen.Set(false)
			m.loadList(taskID, false)
			m.openDoc(taskID, out, true)
		})
	}()
}

func (m *Model) leave(e *docEntry) {
	e.showing = false
	m.app.Post(func() {
		e.td.Settle(func() {
			if !e.showing && m.docs[e.key] == e && e.td.Unsaved() {
				m.notify(fill(trPeek("editor.left"), "name", e.name))
			}
		})
	})
}

func (m *Model) openRenameDialog(taskID, from string) {
	if !m.canActNow(taskID, from) {
		return
	}
	m.renameTask = taskID
	m.renameFrom = from
	m.renameName.Set(from)
	m.renameErr.Set("")
	m.renameBusy.Set(false)
	m.renameOpen.Set(true)
}

func (m *Model) followRename(taskID, from, to string) {
	if from == to {
		return
	}
	oldKey := m.docKey(taskID, from)
	e := m.docs[oldKey]
	m.notes.move(oldKey, m.docKey(taskID, to))
	if e != nil {
		e.td.HandOver()
		e.td.SetVisible(false)
		delete(m.docs, oldKey)
	}
	m.drafts.Move("doc:"+oldKey, "doc:"+m.docKey(taskID, to))
	if m.active[taskID] == from {
		m.active[taskID] = to
		m.activeTitle.Set(to)
	}
}

func (m *Model) submitRename() {
	taskID := m.renameTask
	from := m.renameFrom
	to := withExtension(m.renameName.Peek())
	if to == "" || m.renameBusy.Peek() {
		return
	}
	m.renameBusy.Set(true)
	m.renameErr.Set("")
	go func() {
		var made struct {
			Name string `json:"name"`
		}
		err := kit.Call(m.app, callTimeout, "doc.rename", map[string]any{"taskId": taskID, "name": from, "to": to}, &made)
		m.app.Post(func() {
			m.renameBusy.Set(false)
			if err != nil {
				m.renameErr.Set(docErrorText(err))
				return
			}
			out := made.Name
			if out == "" {
				out = to
			}
			m.renameOpen.Set(false)
			m.followRename(taskID, from, out)
			m.loadList(taskID, false)
			if m.active[taskID] == out && m.app.RightPanel.Peek() == "doc" {
				m.openDoc(taskID, out, false)
			}
		})
	}()
}

func (m *Model) removeDoc(taskID, name string) {
	if !m.canActNow(taskID, name) {
		return
	}
	go func() {
		var reply struct {
			Trash string `json:"trash"`
		}
		err := kit.Call(m.app, callTimeout, "doc.remove", map[string]any{"taskId": taskID, "name": name}, &reply)
		m.app.Post(func() {
			if err != nil {
				m.fail(err)
				return
			}
			if m.active[taskID] == name && m.app.RightPanel.Peek() == "doc" {
				m.app.RightPanel.Set("files")
			}
			m.loadList(taskID, false)
			m.notifyAction(fill(trPeek("docs.deleted"), "name", name), trPeek("docs.undo"), func() {
				go func() {
					err := kit.Call(m.app, callTimeout, "doc.restore", map[string]any{"taskId": taskID, "trash": reply.Trash}, nil)
					m.app.Post(func() {
						if err != nil {
							m.fail(err)
							return
						}
						m.loadList(taskID, false)
					})
				}()
			})
		})
	}()
}

func (m *Model) restoreDeleted(taskID string, doc ListedHistory) {
	if doc.Text == nil {
		return
	}
	go func() {
		err := kit.Call(m.app, callTimeout, "doc.restoreVersion", map[string]any{
			"taskId": taskID, "name": doc.Name, "version": *doc.Text,
		}, nil)
		m.app.Post(func() {
			if err != nil {
				m.fail(err)
				return
			}
			m.loadList(taskID, false)
			m.openDoc(taskID, doc.Name, false)
		})
	}()
}

func (m *Model) copyText(text string, name string) {
	c := m.ctx
	if c == nil {
		c = ui.Current()
	}
	if c == nil {
		return
	}
	c.Clipboard().SetText(text)
	m.notify(fill(trPeek("docs.copied"), "name", name))
}

func (m *Model) restoreVersion(e *docEntry, version DocVersion, undoing bool) {
	e.td.Settle(func() { m.putBack(e, version, undoing) })
}

func (m *Model) putBack(e *docEntry, version DocVersion, undoing bool) {
	st := e.td.State.Peek()
	why := ""
	switch {
	case st.Conflict != nil:
		why = trPeek("docs.settleFirst")
	case !e.td.Unsaved():
	case st.Error != "":
		why = fill(trPeek("editor.notSaved"), "error", st.Error)
	case st.Held:
		why = trPeek("editor.held")
	default:
		why = trPeek("docs.openFirst")
	}
	if why != "" {
		m.notify(why)
		return
	}
	done, ok := m.once("restore:" + e.key)
	if !ok {
		return
	}
	args := map[string]any{"taskId": e.taskID, "name": e.name, "version": version.ID}
	if st.Disk != nil && st.Disk.Rev != "" {
		args["base"] = st.Disk.Rev
	}
	go func() {
		var reply RestoredText
		err := kit.Call(m.app, callTimeout, "doc.restoreVersion", args, &reply)
		m.app.Post(func() {
			done()
			if err != nil {
				m.fail(err)
				return
			}
			if reply.Rev == "" {
				msg := trPeek("docs.changedMeanwhile")
				if reply.Kept != "" {
					msg += " " + fill(trPeek("editor.keptCopy"), "path", reply.Kept)
				}
				m.notify(msg)
				e.td.ReadAgain()
				m.loadHistory(e, false)
				return
			}
			e.td.ReadAgain()
			m.loadHistory(e, false)
			if reply.Trash != "" {
				trash := reply.Trash
				m.notifyAction(fill(trPeek("docs.restoredTrash"), "path", trash), trPeek("docs.copyPath"), func() { m.copyText(trash, trash) })
				return
			}
			msg := trPeek("docs.restored")
			if undoing {
				msg = trPeek("docs.undone")
			}
			if !undoing && reply.Replaced != nil {
				prev := *reply.Replaced
				m.notifyAction(msg, trPeek("docs.undo"), func() {
					m.restoreVersion(e, DocVersion{ID: prev}, true)
				})
				return
			}
			m.notify(msg)
		})
	}()
}

func (m *Model) toggleFollow(e *docEntry, session DocSession) {
	on := true
	if session.Follow != nil {
		on = !session.Follow.On
	}
	done, ok := m.once("follow:" + session.TaskID + "::" + session.TabID + "::" + e.name)
	if !ok {
		return
	}
	go func() {
		err := kit.Call(m.app, callTimeout, "doc.follow", map[string]any{
			"taskId": session.TaskID, "tabId": session.TabID, "name": e.name, "on": on,
		}, nil)
		m.app.Post(func() {
			done()
			if err != nil {
				m.fail(err)
				return
			}
			m.loadFollows(e, true)
		})
	}()
}

func (m *Model) followFor(e *docEntry, session DocSession, why string) {
	go func() {
		_ = kit.Call(m.app, callTimeout, "doc.follow", map[string]any{
			"taskId": session.TaskID, "tabId": session.TabID, "name": e.name, "on": true, "why": why,
		}, nil)
		m.app.Post(func() { m.loadFollows(e, false) })
	}()
}

func (m *Model) once(key string) (done func(), ok bool) {
	if m.inFlight[key] {
		return nil, false
	}
	m.inFlight[key] = true
	return func() { delete(m.inFlight, key) }, true
}

func (m *Model) tellFollower(e *docEntry, session DocSession) {
	done, ok := m.once("tell:" + session.TaskID + "::" + session.TabID + "::" + e.name)
	if !ok {
		return
	}
	tellDoc(m.app, session.TaskID, session.TabID, e.name, func(reply ToldReply, err error) {
		done()
		if err != nil {
			m.fail(err)
			return
		}
		if reply.Nothing {
			m.notify(trPeek("docFollow.knows"))
			return
		}
		if !reply.Delivered && !reply.Queued {
			msg := reply.Reason
			if msg == "" {
				msg = trPeek("docs.noInput")
			}
			m.notify(msg)
			return
		}
		m.notify(fill(trPeek("docFollow.told"), "session", sessionName(session)))
	})
}

func sessionName(s DocSession) string {
	if s.Tab != nil && *s.Tab != "" {
		return s.Title + " · " + *s.Tab
	}
	return s.Title
}
