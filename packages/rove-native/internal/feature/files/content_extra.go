package files

import (
	"fmt"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var pickedEncodings = []string{"gb18030", "big5", "shift_jis", "euc-kr", "windows-1252", "utf-16le", "utf-16be"}

func encodingName(v string) string {
	switch v {
	case "":
		return i18n.T("files.pickEncoding")
	case "utf-8":
		return "UTF-8"
	case "gb18030":
		return "GBK / GB18030"
	case "big5":
		return "Big5"
	case "shift_jis":
		return "Shift JIS"
	case "euc-kr":
		return "EUC-KR"
	case "windows-1252":
		return "Windows-1252"
	case "utf-16le":
		return "UTF-16 LE"
	case "utf-16be":
		return "UTF-16 BE"
	}
	return v
}

func (m *Model) showEncodingPick(sess *session, c *fileContent) bool {
	if cf := c.conflict; cf != nil && cf.disk != nil && cf.disk.ReadOnly == "encoding" {
		return true
	}
	return c.ready && c.kind != contentHint && c.encoding != "" && m.picked[m.fileDraftKey(sess, c)] != "" &&
		c.conflict == nil && (c.editor == nil || !c.editor.Buffer.Modified())
}

func (m *Model) encodingPick(app *state.App, sess *session, c *fileContent) {
	key := m.fileDraftKey(sess, c)
	if c.pickSig == nil {
		c.pickSig = ui.NewSignal(m.picked[key])
	}
	options := pickedEncodings
	if m.picked[key] == "" {
		options = append([]string{""}, pickedEncodings...)
	}
	ui.SelectNamed(c.pickSig, options, encodingName).Label(i18n.Peek("files.encodingLabel"))
	ui.Watch(c.pickSig.Get, func(v, _ string) {
		if v == "" || v == m.picked[key] || sess.content != c {
			return
		}
		m.keepFileDraft(sess, c)
		m.picked[key] = v
		m.keepPicked(key)
		c.busy = false
		m.reloadContent(sess, c, false)
		m.bump(sess)
	})
}

func (m *Model) encodingView(app *state.App, sess *session, c *fileContent) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start), s.Padding(8, 12)).Children(func() {
		placeholderLine(app, func() string {
			sess.rev.Get()
			if picked := m.picked[m.fileDraftKey(sess, c)]; picked != "" {
				return fmt.Sprintf(i18n.T("files.encodingWrong"), encodingName(picked))
			}
			return i18n.T("files.encodingUnknown")
		})
		m.encodingPick(app, sess, c)
	})
}

func hasWorkingDiff(sess *session, p string) bool {
	for _, row := range sess.diffRows {
		if row.Path == p && row.Scope == "working" {
			return true
		}
	}
	return false
}

func passageQuote(path string, from, to int, text string) string {
	lines := strings.Split(strings.ReplaceAll(text, "\r\n", "\n"), "\n")
	var out []string
	blank := 0
	for _, line := range lines {
		line = strings.TrimRight(line, " \t\r")
		if line == "" {
			blank++
			continue
		}
		if len(out) > 0 && blank > 0 {
			out = append(out, ">")
		}
		blank = 0
		out = append(out, "> "+line)
	}
	if len(out) == 0 {
		return ""
	}
	at := fmt.Sprint(from)
	if to != from {
		at = fmt.Sprintf("%d-%d", from, to)
	}
	return path + ":" + at + "\n" + strings.Join(out, "\n") + "\n\n"
}

func (m *Model) quoteMenu(menu *ui.Menu, sess *session, c *fileContent) {
	sel := c.editor.Selection()
	if sel.Anchor == sel.Head {
		return
	}
	lo := c.editor.Buffer.Pos(min(sel.Anchor, sel.Head))
	hi := c.editor.Buffer.Pos(max(sel.Anchor, sel.Head))
	if hi.Col == 0 && hi.Line > lo.Line {
		hi.Line--
	}
	text := c.editor.SelectedText()
	menu.Item(i18n.Peek("files.quote")).OnClick(func() {
		path := c.fullPath
		if path == "" {
			path = c.path
		}
		quote := passageQuote(path, lo.Line+1, hi.Line+1, text)
		if quote == "" {
			return
		}
		if composerHandle.InsertFor == nil {
			sess.fileNotice, sess.fileNoticeErr = i18n.Peek("files.noInput"), true
			m.bump(sess)
			return
		}
		composerHandle.InsertFor(sess.id, quote)
		if composerHandle.Focus != nil {
			composerHandle.Focus()
		}
	})
}
