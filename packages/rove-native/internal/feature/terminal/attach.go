package terminal

import (
	"context"
	"encoding/base64"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/egoist/mygo/transfer"

	"rove-native/internal/feature/terminal/tabdata"
)

const (
	putMax   = 4 * 1024 * 1024
	partSize = 1024 * 1024
)

type uploadItem struct {
	name string
	mime string
	data []byte
}

type uploadReply struct {
	Path   string `json:"path"`
	Upload string `json:"upload"`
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

func (p *pane) uploadAndPaste(a *active, files []string, items []uploadItem) {
	if len(files) > 0 {
		for _, path := range files {
			raw, err := os.ReadFile(path)
			if err != nil {
				p.uploadFailed(a, err)
				return
			}
			items = append(items, uploadItem{name: filepath.Base(path), data: raw})
		}
	}
	paths := make([]string, 0, len(items))
	for _, it := range items {
		path, err := p.uploadOne(it)
		if err != nil {
			p.uploadFailed(a, err)
			return
		}
		paths = append(paths, path)
	}
	p.m.dispatch(func() {
		if p.closed || p.parked || p.currentActive() != a || a.term == nil {
			return
		}
		if p.Notice.Peek().Kind == NoticeUploadFailed {
			p.Notice.Set(Notice{})
		}
		a.term.Paste(strings.Join(paths, " ") + " ")
	})
}

func (p *pane) uploadFailed(a *active, err error) {
	p.m.dispatch(func() {
		if p.closed || p.parked || p.currentActive() != a {
			return
		}
		p.Notice.Set(Notice{Kind: NoticeUploadFailed, Message: tabdata.ErrorText(err), Error: true})
	})
}

func (p *pane) uploadOne(it uploadItem) (string, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
	defer cancel()
	if len(it.data) <= putMax {
		var reply uploadReply
		args := map[string]any{
			"name": it.name,
			"data": base64.StdEncoding.EncodeToString(it.data),
		}
		if it.mime != "" {
			args["mime"] = it.mime
		}
		if p.taskID != "" {
			args["task"] = p.taskID
		}
		if err := p.m.do(ctx, "attachment.put", args, &reply); err != nil {
			return "", err
		}
		if reply.Path == "" {
			return "", errors.New("attachment returned no path")
		}
		return reply.Path, nil
	}
	upload := ""
	for offset := 0; offset < len(it.data); {
		end := min(offset+partSize, len(it.data))
		var reply uploadReply
		args := map[string]any{
			"name":   it.name,
			"offset": offset,
			"data":   base64.StdEncoding.EncodeToString(it.data[offset:end]),
			"done":   end == len(it.data),
		}
		if it.mime != "" {
			args["mime"] = it.mime
		}
		if p.taskID != "" {
			args["task"] = p.taskID
		}
		if upload != "" {
			args["upload"] = upload
		}
		if err := p.m.do(ctx, "attachment.part", args, &reply); err != nil {
			return "", err
		}
		if reply.Path != "" {
			return reply.Path, nil
		}
		if reply.Upload == "" {
			return "", errors.New("attachment returned no upload id")
		}
		upload = reply.Upload
		offset = end
	}
	return "", errors.New("attachment upload did not finish")
}
