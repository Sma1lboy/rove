package files

import (
	"fmt"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

// composerHandle is the chat composer's handle, captured by an empty
// ComposerArea this feature registers: attaching files and asking in chat
// insert into the engine's prompt through it.
var composerHandle feature.ComposerHandle

func registerComposerBridge(r *feature.Registry) {
	r.AddComposerArea(feature.ComposerArea{
		ID: "files.composer",
		View: func(_ *state.App, h feature.ComposerHandle) {
			composerHandle = h
			ui.OnCleanup(func() { composerHandle = feature.ComposerHandle{} })
			ui.Box()
		},
	})
}

func (m *Model) copyText(text string) {
	if m.ctx != nil {
		m.ctx.WriteClipboard(text)
	}
}

func (m *Model) askInChat(sess *session, p string, start, end int) {
	var text string
	if start > 0 && start != end {
		text = fmt.Sprintf("@%s (lines %d-%d) ", p, start, end)
	} else {
		line := end
		if line <= 0 {
			line = start
		}
		text = fmt.Sprintf("@%s (line %d) ", p, line)
	}
	m.askText(sess, text)
}

func (m *Model) runFileOp(sess *session, op, p, done string) {
	if task, ok := m.taskRow(sess.id); ok && task.Machine != nil && op != "file.openTerminal" {
		sess.fileNotice, sess.fileNoticeErr = fmt.Sprintf(i18n.Peek("files.remoteNoExternal"), task.Machine.Label), true
		m.bump(sess)
		return
	}
	id := sess.id
	var out map[string]any
	m.async(func() error {
		return m.do(op, map[string]any{"taskId": id, "path": p}, &out)
	}, func(err error) {
		if err != nil {
			sess.fileNotice, sess.fileNoticeErr = kit.ErrorText(err), true
		} else {
			sess.fileNotice, sess.fileNoticeErr = done, false
		}
		m.bump(sess)
	})
}

func joinRoot(root, rel string) string {
	return path.Join(strings.TrimSuffix(root, "/"), rel)
}

func (m *Model) treeRowMenu(menu *ui.Menu, sess *session, r treeRow) {
	attachPath := r.path
	if r.dir {
		attachPath += "/"
	}
	menu.Item(i18n.Peek("files.menuAttach")).Shortcut(0, ui.KeyA).OnClick(func() { m.askText(sess, "@"+attachPath+" ") })
	menu.Submenu(i18n.Peek("files.menuCopy"), func(sub *ui.Menu) {
		rel := r.path
		sub.Item(i18n.Peek("files.menuCopyRelative")).OnClick(func() { m.copyText(rel) })
		if sess.root != "" {
			abs := joinRoot(sess.root, r.path)
			sub.Item(i18n.Peek("files.menuCopyAbsolute")).OnClick(func() { m.copyText(abs) })
		}
		name := r.path
		if i := strings.LastIndexByte(name, '/'); i >= 0 {
			name = name[i+1:]
		}
		sub.Item(i18n.Peek("files.menuCopyName")).OnClick(func() { m.copyText(name) })
	})
	menu.Separator()
	if r.dir {
		menu.Item(i18n.Peek("files.menuSearchFolder")).OnClick(func() {
			sess.find.dir = r.path
			if sess.root != "" {
				sess.find.dir = joinRoot(sess.root, r.path)
			}
			sess.find.want = wantSearch
			m.askSearch(sess, 0, false, false)
		})
	}
	if !sess.diffNotRepo {
		menu.Item(i18n.Peek("files.menuDiff")).Shortcut(0, ui.KeyD).OnClick(func() { m.showChanges(sess, r.path) })
	}
	if !r.dir {
		rel := r.path
		menu.Item(i18n.Peek("files.menuOpenExternal")).Shortcut(0, ui.KeyO).OnClick(func() {
			m.runFileOp(sess, "file.openExternal", rel, i18n.Peek("files.openedExternal"))
		})
	}
	rel := r.path
	menu.Item(i18n.Peek("files.menuReveal")).OnClick(func() { m.runFileOp(sess, "file.reveal", rel, "") })
	menu.Separator()
	menu.Item(i18n.Peek("files.menuTerminal")).OnClick(func() { m.runFileOp(sess, "file.openTerminal", rel, "") })
}

func rememberFile(sess *session, p string) {
	if p == "" {
		return
	}
	kept := make([]string, 0, len(sess.recent)+1)
	kept = append(kept, p)
	for _, other := range sess.recent {
		if other != p && len(kept) < 20 {
			kept = append(kept, other)
		}
	}
	sess.recent = kept
}

// resolveMarkdownTarget turns a markdown link into a worktree-relative path
// the Files panel can open; external links and paths outside the worktree
// are left to the markdown view.
func resolveMarkdownTarget(fromPath, target, root string) (string, bool) {
	u := strings.TrimSpace(target)
	if u == "" || strings.HasPrefix(u, "#") {
		return "", false
	}
	low := strings.ToLower(u)
	for _, prefix := range []string{"http://", "https://", "mailto:", "data:", "javascript:", "ftp://", "vscode://"} {
		if strings.HasPrefix(low, prefix) {
			return "", false
		}
	}
	if i := strings.IndexByte(u, '#'); i >= 0 {
		u = u[:i]
	}
	if i := strings.IndexByte(u, '?'); i >= 0 {
		u = u[:i]
	}
	if u == "" {
		return "", false
	}
	if un, err := url.PathUnescape(u); err == nil {
		u = un
	}
	u = stripLineSuffix(u)
	var rel string
	switch {
	case strings.HasPrefix(u, "file://"):
		u = strings.TrimPrefix(u, "file://")
		fallthrough
	case strings.HasPrefix(u, "/"):
		base := strings.TrimSuffix(root, "/")
		if base == "" || !strings.HasPrefix(path.Clean(u), base+"/") {
			return "", false
		}
		rel = strings.TrimPrefix(path.Clean(u), base+"/")
	case filepath.IsAbs(u):
		return "", false
	default:
		rel = path.Join(path.Dir(fromPath), u)
	}
	rel = path.Clean(rel)
	if rel == "." || rel == ".." || strings.HasPrefix(rel, "../") || strings.HasPrefix(rel, "/") {
		return "", false
	}
	return rel, true
}

func stripLineSuffix(u string) string {
	i := strings.LastIndexByte(u, ':')
	if i <= 0 || i == len(u)-1 {
		return u
	}
	for _, c := range u[i+1:] {
		if c < '0' || c > '9' {
			return u
		}
	}
	return u[:i]
}

func (m *Model) markdownOptions(sess *session, c *fileContent) *markdown.Options {
	opts := &markdown.Options{Theme: m.mdOpts.Theme}
	if sess.root != "" {
		dir := filepath.Join(sess.root, filepath.FromSlash(path.Dir(c.path)))
		base := markdown.FileImages(dir)
		opts.LoadImage = func(u string) (ui.ImageSource, error) {
			if strings.Contains(u, "://") || strings.HasPrefix(u, "data:") || filepath.IsAbs(u) || strings.HasPrefix(u, "file:") {
				return nil, os.ErrNotExist
			}
			return base(u)
		}
	}
	opts.OnLink = func(dest string) bool {
		if rel, ok := resolveMarkdownTarget(c.path, dest, sess.root); ok {
			m.openFile(sess, rel)
			return true
		}
		return false
	}
	return opts
}
