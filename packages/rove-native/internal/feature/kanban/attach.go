package kanban

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"rove-native/internal/attach"
	"rove-native/internal/kit"
)

func placeholderIndex(body string) int {
	max := -1
	for _, line := range strings.Split(body, "\n") {
		for _, prefix := range []string{"images[", "pdf[", "files["} {
			if !strings.HasPrefix(line, prefix) {
				continue
			}
			rest := line[len(prefix):]
			i := strings.Index(rest, "]:")
			if i <= 0 {
				continue
			}
			if n, err := strconv.Atoi(rest[:i]); err == nil && n > max {
				max = n
			}
		}
	}
	return max + 1
}

func appendPlaceholder(body, path string) string {
	trimmed := strings.TrimRight(body, " \t\r\n")
	line := attach.Label(path, placeholderIndex(body)) + ": " + path
	if trimmed == "" {
		return line
	}
	return trimmed + "\n" + line
}

func (m *Model) AttachPaths(paths []string) {
	var valid []string
	var names []string
	for _, path := range paths {
		if path == "" {
			continue
		}
		info, err := os.Stat(path)
		if err != nil {
			kit.Toast(m.ctx, "error", kit.ErrorText(err))
			continue
		}
		name := filepath.Base(path)
		if info.Size() > attach.MaxBytes {
			kit.Toast(m.ctx, "error", fill("kanban.attachTooLarge", "name", name))
			continue
		}
		valid = append(valid, path)
		names = append(names, name)
	}
	if len(valid) == 0 {
		return
	}
	createAt, issueAt := m.DrawerCreate.Peek(), m.DrawerIssue.Peek()
	sameDrawer := func() bool {
		return m.DrawerOpen.Peek() && m.DrawerCreate.Peek() == createAt && m.DrawerIssue.Peek() == issueAt
	}
	key, base := m.drawerKey, m.drawerBase
	m.Uploading.Update(func(n int) int { return n + len(valid) })
	go func() {
		type result struct {
			path string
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
				uploaded, _, err := attach.Put(ctx, req, "", name, attach.Mime(name, data), data)
				results[i] = result{path: uploaded, name: name, err: err}
			}(i, path)
		}
		wg.Wait()
		m.post(func() {
			m.Uploading.Update(func(n int) int { return n - len(valid) })
			if sameDrawer() {
				m.FormBody.Update(func(body string) string {
					for _, res := range results {
						if res.err == nil && res.path != "" {
							body = appendPlaceholder(body, res.path)
						}
					}
					return body
				})
			} else {
				var paths []string
				for _, res := range results {
					if res.err == nil && res.path != "" {
						paths = append(paths, res.path)
					}
				}
				m.attachToDraft(key, base, paths)
			}
			for _, res := range results {
				if res.err == nil {
					continue
				}
				if errors.Is(res.err, attach.ErrTooLarge) {
					kit.Toast(m.ctx, "error", fill("kanban.attachTooLarge", "name", res.name))
				} else {
					kit.Toast(m.ctx, "error", kit.ErrorText(res.err))
				}
			}
		})
	}()
}

func (m *Model) AttachBytes(name string, data []byte) {
	if len(data) > attach.MaxBytes {
		kit.Toast(m.ctx, "error", fill("kanban.attachTooLarge", "name", name))
		return
	}
	createAt, issueAt := m.DrawerCreate.Peek(), m.DrawerIssue.Peek()
	sameDrawer := func() bool {
		return m.DrawerOpen.Peek() && m.DrawerCreate.Peek() == createAt && m.DrawerIssue.Peek() == issueAt
	}
	key, base := m.drawerKey, m.drawerBase
	m.Uploading.Update(func(n int) int { return n + 1 })
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		req := func(ctx context.Context, op string, args any, out any) error {
			return m.do(ctx, op, args, out)
		}
		uploaded, _, err := attach.Put(ctx, req, "", name, attach.Mime(name, data), data)
		m.post(func() {
			m.Uploading.Update(func(n int) int { return n - 1 })
			if err != nil {
				kit.Toast(m.ctx, "error", kit.ErrorText(err))
				return
			}
			if sameDrawer() {
				m.FormBody.Update(func(body string) string { return appendPlaceholder(body, uploaded) })
			} else {
				m.attachToDraft(key, base, []string{uploaded})
			}
		})
	}()
}

func (m *Model) PasteIntoBody(text string) bool {
	png, files := attach.Clipboard()
	if len(files) > 0 {
		m.AttachPaths(files)
		return true
	}
	if len(png) > 0 {
		m.AttachBytes("pasted-image.png", png)
		return true
	}
	return false
}
