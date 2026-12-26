package bots

import (
	"context"
	"encoding/base64"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"time"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/attach"
	"rove-native/internal/avatar"
	"rove-native/internal/i18n"
)

type GroupThreadItem struct {
	Root  string      `json:"root"`
	Quote *GroupQuote `json:"quote"`
	Count int         `json:"count"`
	At    float64     `json:"at"`
}

func poseKey(pose avatar.Pose) string {
	switch pose {
	case avatar.Working:
		return "working"
	case avatar.Waiting:
		return "waiting"
	case avatar.Done:
		return "done"
	case avatar.Failed:
		return "failed"
	case avatar.Asleep:
		return "asleep"
	}
	return "idle"
}

func decodeDataURL(raw string) (ui.ImageSource, bool) {
	i := strings.Index(raw, "base64,")
	if i < 0 || !strings.HasPrefix(raw, "data:image/") {
		return nil, false
	}
	data, err := base64.StdEncoding.DecodeString(raw[i+7:])
	if err != nil {
		return nil, false
	}
	src, err := ui.DecodeImage(data)
	if err != nil {
		return nil, false
	}
	return src, true
}

func (m *Model) avatarImage(taskID, pose string) (ui.ImageSource, bool) {
	m.mu.Lock()
	defer m.mu.Unlock()
	set := m.images[taskID]
	if set == nil {
		return nil, false
	}
	if pose != "" {
		if src := set[pose]; src != nil {
			return src, true
		}
	}
	if src := set["idle"]; src != nil {
		return src, true
	}
	return nil, false
}

func (m *Model) groupImage(path string) ui.ImageSource {
	m.mu.Lock()
	if src := m.media[path]; src != nil {
		m.mu.Unlock()
		return src
	}
	if m.mediaAsked[path] {
		m.mu.Unlock()
		return nil
	}
	m.mediaAsked[path] = true
	m.mu.Unlock()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Base64 string `json:"base64"`
		}
		if err := m.do(ctx, "attachment.get", map[string]any{"path": path}, &reply); err != nil {
			return
		}
		data, err := base64.StdEncoding.DecodeString(reply.Base64)
		if err != nil {
			return
		}
		src, err := ui.DecodeImage(data)
		if err != nil {
			return
		}
		m.mu.Lock()
		m.media[path] = src
		m.mu.Unlock()
		m.post(func() { m.GroupMediaRev.Update(func(v int) int { return v + 1 }) })
	}()
	return nil
}

func (m *Model) syncTurns() {
	root := m.ThreadRoot.Peek()
	var turns []GroupTurn
	if root != "" {
		turns = append([]GroupTurn(nil), m.ThreadTurns.Peek()...)
	} else {
		for _, t := range m.History.Peek() {
			if t.Thread == "" {
				turns = append(turns, t)
			}
		}
		th := m.Thread.Peek()
		if th.Turn != nil && th.Turn.Thread == "" {
			found := false
			for i := range turns {
				if turns[i].Seq == th.Turn.Seq {
					turns[i] = *th.Turn
					found = true
					break
				}
			}
			if !found && (len(turns) == 0 || turns[len(turns)-1].Seq < th.Turn.Seq) {
				turns = append(turns, *th.Turn)
			}
		}
	}
	if reflect.DeepEqual(m.Turns.Peek(), turns) {
		return
	}
	m.Turns.Set(turns)
}

func (m *Model) OpenThread(id, root string) {
	if root == "" {
		return
	}
	m.ThreadRoot.Set(root)
	m.ThreadTurns.Set(nil)
	m.ThreadLoaded.Set(false)
	m.ThreadErr.Set("")
	m.syncTurns()
	m.loadThread(id, root)
}

func (m *Model) CloseThread() {
	if m.ThreadRoot.Peek() == "" {
		return
	}
	m.ThreadRoot.Set("")
	m.ThreadTurns.Set(nil)
	m.ThreadLoaded.Set(true)
	m.ThreadErr.Set("")
	m.syncTurns()
}

func (m *Model) loadThread(id, root string) {
	key := "thread:" + id + ":" + root
	if !m.claim(key) {
		return
	}
	go func() {
		defer m.release(key)
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Turns []GroupTurn `json:"turns"`
		}
		err := m.do(ctx, "bots.groupThreadRead", map[string]any{"id": id, "root": root}, &reply)
		m.post(func() {
			if m.GroupID.Peek() != id || m.ThreadRoot.Peek() != root {
				return
			}
			if err != nil {
				m.ThreadErr.Set(errorText(err))
				m.ThreadLoaded.Set(true)
				return
			}
			m.ThreadErr.Set("")
			m.ThreadTurns.Set(reply.Turns)
			m.ThreadLoaded.Set(true)
			m.syncTurns()
		})
	}()
}

func (m *Model) loadThreads(id string) {
	if id == "" {
		return
	}
	key := "threads:" + id
	if !m.claim(key) {
		return
	}
	go func() {
		defer m.release(key)
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Threads []GroupThreadItem `json:"threads"`
		}
		err := m.do(ctx, "bots.groupThreads", map[string]any{"id": id}, &reply)
		m.post(func() {
			if m.GroupID.Peek() != id {
				return
			}
			if err == nil {
				m.ThreadList.Set(reply.Threads)
			}
			m.ThreadListLoaded.Set(true)
		})
	}()
}

func (m *Model) QuoteMessage(ref string, member *GroupMember, excerpt string) {
	excerpt = strings.TrimSpace(excerpt)
	if excerpt == "" {
		return
	}
	quote := &GroupQuote{Ref: ref, Excerpt: truncateRunes(excerpt, 160)}
	if member != nil {
		cp := *member
		quote.Member = &cp
	}
	m.GroupQuote.Set(quote)
}

func (m *Model) ClearQuote() {
	m.GroupQuote.Set(nil)
}

func (m *Model) RemoveGroupFile(path string) {
	m.GroupFiles.Update(func(old []GroupFile) []GroupFile {
		next := make([]GroupFile, 0, len(old))
		for _, f := range old {
			if f.Path != path {
				next = append(next, f)
			}
		}
		return next
	})
}

func (m *Model) AttachGroupPaths(paths []string) {
	var valid []string
	var names []string
	for _, path := range paths {
		if path == "" {
			continue
		}
		info, err := os.Stat(path)
		if err != nil {
			m.toast("error", errorText(err))
			continue
		}
		name := filepath.Base(path)
		if info.Size() > attach.MaxBytes {
			m.toast("error", groupFill("bots.filesBig", "names", name))
			continue
		}
		valid = append(valid, path)
		names = append(names, name)
	}
	if len(valid) == 0 {
		return
	}
	if len(m.GroupFiles.Peek())+len(valid) > 5 {
		m.toast("error", groupFill("bots.tooManyFiles", "limit", "5"))
		return
	}
	groupID := m.GroupID.Peek()
	m.GroupUploading.Update(func(n int) int { return n + len(valid) })
	go func() {
		type result struct {
			file GroupFile
			err  error
			name string
		}
		results := make([]result, len(valid))
		var wg sync.WaitGroup
		for i, path := range valid {
			wg.Add(1)
			go func(i int, path string) {
				defer wg.Done()
				name := names[i]
				data, err := attach.ReadFile(path)
				if err != nil {
					results[i] = result{name: name, err: err}
					return
				}
				ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
				defer cancel()
				req := func(ctx context.Context, op string, args any, out any) error {
					return m.do(ctx, op, args, out)
				}
				uploaded, kind, err := attach.Put(ctx, req, "", name, attach.Mime(name, data), data)
				results[i] = result{file: GroupFile{Name: name, Path: uploaded, Kind: kind, Bytes: len(data)}, name: name, err: err}
			}(i, path)
		}
		wg.Wait()
		m.post(func() {
			if m.GroupID.Peek() != groupID {
				return
			}
			m.GroupUploading.Update(func(n int) int { return n - len(valid) })
			for _, res := range results {
				if res.err != nil {
					if res.err == attach.ErrTooLarge {
						m.toastError(groupFill("bots.filesBig", "names", res.name))
					} else {
						m.toastError(errorText(res.err))
					}
					continue
				}
				added := false
				m.GroupFiles.Update(func(old []GroupFile) []GroupFile {
					if len(old) >= 5 {
						return old
					}
					added = true
					return append(append([]GroupFile(nil), old...), res.file)
				})
				if !added {
					m.toastError(groupFill("bots.tooManyFiles", "limit", "5"))
				}
			}
		})
	}()
}

func (m *Model) AttachGroupBytes(name string, data []byte) {
	if len(data) > attach.MaxBytes {
		m.toast("error", groupFill("bots.filesBig", "names", name))
		return
	}
	if len(m.GroupFiles.Peek()) >= 5 {
		m.toast("error", groupFill("bots.tooManyFiles", "limit", "5"))
		return
	}
	groupID := m.GroupID.Peek()
	m.GroupUploading.Update(func(n int) int { return n + 1 })
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		req := func(ctx context.Context, op string, args any, out any) error {
			return m.do(ctx, op, args, out)
		}
		uploaded, kind, err := attach.Put(ctx, req, "", name, attach.Mime(name, data), data)
		m.post(func() {
			if m.GroupID.Peek() != groupID {
				return
			}
			m.GroupUploading.Update(func(n int) int { return n - 1 })
			if err != nil {
				m.toastError(errorText(err))
				return
			}
			added := false
			m.GroupFiles.Update(func(old []GroupFile) []GroupFile {
				if len(old) >= 5 {
					return old
				}
				added = true
				return append(append([]GroupFile(nil), old...), GroupFile{Name: name, Path: uploaded, Kind: kind, Bytes: len(data)})
			})
			if !added {
				m.toastError(groupFill("bots.tooManyFiles", "limit", "5"))
			}
		})
	}()
}

func (m *Model) PasteGroupFiles() bool {
	png, files := attach.Clipboard()
	if len(files) > 0 {
		m.AttachGroupPaths(files)
		return true
	}
	if len(png) > 0 {
		m.AttachGroupBytes("pasted-image.png", png)
		return true
	}
	return false
}

func (m *Model) toastError(msg string) {
	if m.ctx == nil {
		return
	}
	m.ctx.AddToast(ui.Toast{ID: "bots-error", Type: "error", Title: msg})
}

func (m *Model) PickGroupFiles() {
	go func() {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Multiple: true})
		if err != nil {
			m.post(func() { m.toastError(errorText(err)) })
			return
		}
		m.post(func() {
			if len(paths) > 0 {
				m.AttachGroupPaths(paths)
			}
		})
	}()
}

func groupFill(key string, kv ...string) string {
	s := i18n.Peek(key)
	for i := 0; i+1 < len(kv); i += 2 {
		s = strings.ReplaceAll(s, "{"+kv[i]+"}", kv[i+1])
	}
	return s
}
