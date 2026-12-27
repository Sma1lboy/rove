package docs

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"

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
	e := m.docs[m.docKey(taskID, name)]
	if e == nil {
		return true
	}
	st := e.td.State.Peek()
	if st.Phase == textdoc.PhaseReady && st.Conflict != nil {
		m.notify(trPeek("docs.settleFirst"))
		return false
	}
	if e.td.Unsaved() {
		m.notify(trPeek("docs.openFirst"))
		return false
	}
	return true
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
	m.drafts.Move("doc:"+oldKey, "doc:"+m.docKey(taskID, to))
	m.notes.move(oldKey, m.docKey(taskID, to))
	if e != nil {
		e.td.SetVisible(false)
		delete(m.docs, oldKey)
	}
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

func (m *Model) openImportDialog(taskID string) {
	m.importTask = taskID
	m.importPath.Set("")
	m.importName.Set("")
	m.importErr.Set("")
	m.importBusy.Set(false)
	m.importFiles.Set(nil)
	m.importFilesErr.Set("")
	m.importFilesLoad.Set(true)
	m.importOpen.Set(true)
	go func() {
		files, err := fetchFilesList(m.app, taskID)
		m.app.Post(func() {
			m.importFilesLoad.Set(false)
			if err != nil {
				m.importFilesErr.Set(docErrorText(err))
				return
			}
			m.importFiles.Set(files)
		})
	}()
}

func (m *Model) submitImport() {
	taskID := m.importTask
	path := strings.TrimSpace(m.importPath.Peek())
	name := strings.TrimSpace(m.importName.Peek())
	if path == "" || m.importBusy.Peek() {
		return
	}
	m.importBusy.Set(true)
	m.importErr.Set("")
	args := map[string]any{"taskId": taskID, "path": path}
	if name != "" {
		args["name"] = name
	}
	go func() {
		var made struct {
			Name string `json:"name"`
		}
		err := kit.Call(m.app, callTimeout, "doc.import", args, &made)
		m.app.Post(func() {
			m.importBusy.Set(false)
			if err != nil {
				m.importErr.Set(docErrorText(err))
				return
			}
			m.importOpen.Set(false)
			m.loadList(taskID, false)
			out := made.Name
			if out == "" {
				out = nameFromPath(path)
			}
			m.openDoc(taskID, out, false)
		})
	}()
}

func (m *Model) openExportDialog(taskID, name string) {
	if !m.canActNow(taskID, name) {
		return
	}
	m.exportTask = taskID
	m.exportName = name
	m.exportTyped.Set("")
	m.exportAsked = ""
	m.exportErr.Set("")
	m.exportBusy.Set(false)
	m.exportPreview.Set(nil)
	m.exportFailed.Set("")
	m.exportLoading.Set(true)
	m.exportOpen.Set(true)
	m.loadExportPreview("")
}

func (m *Model) loadExportPreview(path string) {
	m.exportGen++
	gen := m.exportGen
	taskID, name := m.exportTask, m.exportName
	m.exportAsked = path
	m.exportLoading.Set(true)
	m.exportFailed.Set("")
	go func() {
		preview, err := fetchExportPreview(m.app, taskID, name, path)
		m.app.Post(func() {
			if gen != m.exportGen {
				return
			}
			m.exportLoading.Set(false)
			if err != nil {
				m.exportFailed.Set(docErrorText(err))
				return
			}
			m.exportPreview.Set(&preview)
			if m.exportTyped.Peek() == "" {
				m.exportTyped.Set(preview.Path)
			}
		})
	}()
}

func (m *Model) exportDebounce(value string) {
	trimmed := strings.TrimSpace(value)
	if trimmed == m.exportAsked {
		return
	}
	m.exportGen++
	gen := m.exportGen
	if m.exportTimer != nil {
		m.exportTimer.Stop()
	}
	m.exportTimer = time.AfterFunc(300*time.Millisecond, func() {
		m.app.Post(func() {
			if gen != m.exportGen {
				return
			}
			m.loadExportPreview(trimmed)
		})
	})
}

func (m *Model) submitExport() {
	shown := m.exportPreview.Peek()
	if shown == nil || m.exportBusy.Peek() {
		return
	}
	taskID, name := m.exportTask, m.exportName
	args := map[string]any{"taskId": taskID, "name": name, "path": shown.Path, "rev": shown.Rev}
	if shown.Base != nil && *shown.Base != "" {
		args["base"] = *shown.Base
	}
	m.exportBusy.Set(true)
	m.exportErr.Set("")
	go func() {
		var reply struct {
			Rev      string          `json:"rev"`
			Locked   bool            `json:"locked"`
			Conflict json.RawMessage `json:"conflict"`
			Kept     string          `json:"kept"`
		}
		err := kit.Call(m.app, callTimeout, "doc.export", args, &reply)
		m.app.Post(func() {
			m.exportBusy.Set(false)
			if err != nil {
				m.exportErr.Set(docErrorText(err))
				m.loadExportPreview(shown.Path)
				return
			}
			if reply.Rev == "" {
				msg := trPeek("docs.exportChanged")
				if reply.Kept != "" {
					msg += " " + fill(trPeek("editor.keptCopy"), "path", reply.Kept)
				}
				m.exportErr.Set(msg)
				m.loadExportPreview(shown.Path)
				return
			}
			m.exportOpen.Set(false)
			m.notify(fill(trPeek("docs.exported"), "path", shown.Path))
		})
	}()
}

func (m *Model) openShareDialog(taskID, name string) {
	if !m.canActNow(taskID, name) {
		return
	}
	m.shareTask = taskID
	m.shareName = name
	m.sharePreview.Set(nil)
	m.shareMade.Set(nil)
	m.shareRev.Set("")
	m.shareErr.Set("")
	m.shareBusy.Set(false)
	m.shareFailed.Set("")
	m.shareLoading.Set(true)
	m.shareOpen.Set(true)
	m.loadSharePreview()
}

func (m *Model) loadSharePreview() {
	m.shareLoading.Set(true)
	m.shareFailed.Set("")
	taskID, name := m.shareTask, m.shareName
	go func() {
		preview, err := fetchSharePreview(m.app, taskID, name)
		m.app.Post(func() {
			m.shareLoading.Set(false)
			if err != nil {
				m.shareFailed.Set(docErrorText(err))
				return
			}
			m.sharePreview.Set(&preview)
		})
	}()
}

func (m *Model) publishShare() {
	preview := m.sharePreview.Peek()
	if preview == nil || m.shareBusy.Peek() {
		return
	}
	taskID, name := m.shareTask, m.shareName
	m.shareBusy.Set(true)
	m.shareErr.Set("")
	go func() {
		var done struct {
			Page DocSharedPage `json:"page"`
		}
		err := kit.Call(m.app, callTimeout, "doc.share", map[string]any{"taskId": taskID, "name": name, "rev": preview.Rev}, &done)
		m.app.Post(func() {
			m.shareBusy.Set(false)
			if err != nil {
				m.shareErr.Set(docErrorText(err))
				m.loadSharePreview()
				return
			}
			page := done.Page
			m.shareMade.Set(&page)
			m.shareRev.Set(preview.Rev)
		})
	}()
}

func (m *Model) downloadDoc(taskID, name string) {
	go func() {
		var reply docReadReply
		err := kit.Call(m.app, callTimeout, "doc.read", map[string]any{"taskId": taskID, "name": name}, &reply)
		if err != nil {
			m.app.Post(func() { m.fail(err) })
			return
		}
		var disk textdoc.Disk
		if len(reply.Doc) == 0 || json.Unmarshal(reply.Doc, &disk) != nil || disk.ReadOnly != "" {
			m.app.Post(func() { m.notify(trPeek("docs.gone")) })
			return
		}
		home, herr := os.UserHomeDir()
		if herr != nil {
			m.app.Post(func() { m.notify(herr.Error()) })
			return
		}
		dir := filepath.Join(home, "Downloads")
		_ = os.MkdirAll(dir, 0o755)
		path := filepath.Join(dir, filepath.Base(name))
		if werr := os.WriteFile(path, []byte(disk.Text), 0o644); werr != nil {
			m.app.Post(func() { m.notify(werr.Error()) })
			return
		}
		m.app.Post(func() { m.notify(fill(trPeek("docs.exported"), "path", path)) })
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

func (m *Model) addToMessage(taskID, text string, inline bool) {
	if r := m.registry; r != nil && r.InsertComposerFor(taskID, text, inline) {
		if inline {
			m.notify(trPeek("docs.quoted"))
		}
		return
	}
	tabID := firstEngineTab(m.app, taskID)
	go func() {
		var reply struct {
			Delivered bool `json:"delivered"`
			Queued    bool `json:"queued"`
		}
		err := kit.Call(m.app, callTimeout, "tab.send", map[string]any{"taskId": taskID, "tabId": tabID, "prompt": text, "aside": true}, &reply)
		m.app.Post(func() {
			if err != nil {
				m.fail(err)
				return
			}
			if !reply.Delivered && !reply.Queued {
				m.notify(trPeek("docs.noInput"))
				return
			}
			m.notify(trPeek("docs.quoted"))
		})
	}()
}

func (m *Model) restoreVersion(e *docEntry, version DocVersion, undoing bool) {
	st := e.td.State.Peek()
	if st.Conflict != nil {
		m.notify(trPeek("docs.settleFirst"))
		return
	}
	if e.td.Unsaved() {
		e.td.SaveNow()
		m.notify(trPeek("docs.openFirst"))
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
				m.notify(fill(trPeek("docs.restoredTrash"), "path", reply.Trash))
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
	go func() {
		err := kit.Call(m.app, callTimeout, "doc.follow", map[string]any{
			"taskId": session.TaskID, "tabId": session.TabID, "name": e.name, "on": on,
		}, nil)
		m.app.Post(func() {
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

func (m *Model) tellFollower(e *docEntry, session DocSession) {
	tellDoc(m.app, session.TaskID, session.TabID, e.name, func(reply ToldReply, err error) {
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
