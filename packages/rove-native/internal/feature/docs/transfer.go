package docs

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"time"

	"rove-native/internal/kit"
	"rove-native/internal/textdoc"
)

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
