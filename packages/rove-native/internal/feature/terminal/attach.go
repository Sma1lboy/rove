package terminal

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo/transfer"

	"rove-native/internal/attach"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

type uploadItem struct {
	name string
	mime string
	path string
	data []byte
}

func (p *pane) onPaste(data transfer.Data) bool {
	if files, err := data.Files(); err == nil && len(files) > 0 {
		a := p.currentActive()
		if a == nil {
			return false
		}
		go p.uploadAndPaste(a, files, nil)
		return true
	}
	if _, ok := data.Preferred(transfer.PNG); ok {
		raw, err := data.Read(transfer.PNG)
		if err == nil && len(raw) > 0 {
			a := p.currentActive()
			if a == nil {
				return false
			}
			go p.uploadAndPaste(a, nil, []uploadItem{{name: "clipboard.png", mime: "image/png", data: raw}})
			return true
		}
	}
	return false
}

func (p *pane) onDrop(paths []string) bool {
	if len(paths) == 0 {
		return false
	}
	a := p.currentActive()
	if a == nil {
		return false
	}
	go p.uploadAndPaste(a, paths, nil)
	return true
}

type File struct {
	Name, Mime string
	Data       []byte
}

func PasteFiles(app *state.App, taskID string, files []File, failed func()) bool {
	m := managerIf(app)
	if m == nil {
		return false
	}
	var target *pane
	m.mu.Lock()
	for p := range m.panes {
		if p.taskID == taskID && !p.closed && !p.parked && p.currentActive() != nil && (target == nil || p.Focused.Peek()) {
			target = p
		}
	}
	m.mu.Unlock()
	if target == nil {
		return false
	}
	items := make([]uploadItem, len(files))
	for i, f := range files {
		items[i] = uploadItem{name: f.Name, mime: f.Mime, data: f.Data}
	}
	a := target.currentActive()
	go func() {
		if !target.uploadAndPaste(a, nil, items) {
			app.Post(failed)
		}
	}()
	return true
}

func (p *pane) uploadAndPaste(a *active, files []string, items []uploadItem) bool {
	for _, path := range files {
		items = append(items, uploadItem{name: filepath.Base(path), path: path})
	}
	paths := make([]string, 0, len(items))
	var failed string
	for _, it := range items {
		path, err := p.uploadOne(it)
		switch {
		case errors.Is(err, attach.ErrTooLarge):
			failed = strings.ReplaceAll(i18n.Peek("terminal.attachTooLarge"), "{name}", it.name)
		case err != nil:
			failed = kit.ErrorText(err)
		default:
			paths = append(paths, path)
		}
	}
	p.m.dispatch(func() {
		if p.closed || p.parked || p.currentActive() != a {
			return
		}
		if failed != "" {
			p.Notice.Set(Notice{Kind: NoticeUploadFailed, Message: failed, Error: true})
		} else if p.Notice.Peek().Kind == NoticeUploadFailed {
			p.Notice.Set(Notice{})
		}
		if len(paths) > 0 && a.term != nil {
			a.term.Paste(strings.Join(paths, " ") + " ")
		}
	})
	return failed == ""
}

func (p *pane) uploadOne(it uploadItem) (string, error) {
	if it.path != "" {
		data, err := attach.ReadFile(it.path)
		if err != nil {
			return "", err
		}
		it.data, it.mime = data, attach.Mime(it.name, data)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	path, _, err := attach.Put(ctx, p.app.Client.Request, p.taskID, it.name, it.mime, it.data)
	return path, err
}
