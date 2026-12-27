package files

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/video"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
)

func (m *Model) taskRow(id string) (bridge.TaskRow, bool) {
	if m.app == nil || m.app.Tasks == nil {
		return bridge.TaskRow{}, false
	}
	for _, t := range m.app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func (m *Model) sshRepo(id string) bool {
	t, ok := m.taskRow(id)
	return ok && strings.HasPrefix(t.Repo, "ssh://")
}

func (m *Model) remoteTask(id string) bool {
	t, ok := m.taskRow(id)
	return ok && (t.Machine != nil || strings.HasPrefix(t.Repo, "ssh://"))
}

func isMediaKind(k fileKind) bool { return k == kindVideo || k == kindPDF || k == kindAudio }

func (m *Model) reloadContent(s *session, c *fileContent, useKnown bool) {
	if c.busy || c.saving {
		return
	}
	c.busy = true
	c.seq++
	seq, epoch := c.seq, c.epoch
	if !c.ready {
		c.loading = true
	}
	id, p := s.id, c.path
	known, size := "", c.size
	if useKnown && c.ready {
		known = c.rev
	}
	kind := kindOf(p)
	encoding := m.picked[m.fileDraftKey(s, c)]
	root, remote := s.root, m.remoteTask(id)
	var res contentResult
	m.async(func() error {
		if isMediaKind(kind) {
			local := p
			if !strings.HasPrefix(p, "/") {
				local = ""
				if root != "" {
					local = filepath.Join(root, p)
				}
			}
			if !remote && local != "" {
				st, err := os.Stat(local)
				if errors.Is(err, os.ErrNotExist) {
					res.kind, res.hint = contentHint, hintGone
					return nil
				}
				if err == nil && !st.IsDir() {
					return localMedia(local, st, kind, known, size, &res)
				}
			}
			return m.fetchMedia(id, p, kind, known, size, &res)
		}
		if kind == kindImage || kind == kindSVG {
			img, decodeFailed, err := m.loadImage(id, p)
			if err != nil {
				if kind == kindSVG {
					return m.readText(id, p, known, encoding, &res)
				}
				return err
			}
			if decodeFailed {
				if kind == kindSVG {
					return m.readText(id, p, known, encoding, &res)
				}
				res.kind = contentError
				res.decodeErr = true
				res.fromImage = true
				res.size = img.size
				res.rev = img.version
				return nil
			}
			res.fromImage = true
			res.size = img.size
			res.rev = img.version
			res.kind = contentImage
			res.img, res.imgW, res.imgH = img.src, img.w, img.h
			return nil
		}
		return m.readText(id, p, known, encoding, &res)
	}, func(err error) {
		m.finishContent(s, c, seq, epoch, res, err)
	})
}

func (m *Model) readText(id, p, known, encoding string, res *contentResult) error {
	res.kind = contentText
	res.hint = hintNone
	res.fromImage = false
	res.text = ""
	var reply fileTextReply
	args := map[string]any{"taskId": id, "path": p}
	if known != "" {
		args["known"] = known
	}
	if encoding != "" {
		args["encoding"] = encoding
	}
	if err := m.do("files.text", args, &reply); err != nil {
		return err
	}
	res.fullPath = reply.Path
	raw := strings.TrimSpace(string(reply.File))
	if raw == "" || raw == "null" {
		res.kind = contentHint
		res.hint = hintGone
		return nil
	}
	if raw == `"unchanged"` {
		res.unchanged = true
		return nil
	}
	var f fileTextFile
	if err := json.Unmarshal(reply.File, &f); err != nil {
		return err
	}
	res.rev = f.Rev
	res.encoding = f.Encoding
	if f.ReadOnly != "" {
		res.kind = contentHint
		switch f.ReadOnly {
		case "too-large":
			res.hint = hintTooLarge
		case "encoding":
			res.hint = hintEncoding
		default:
			res.hint = hintBinary
		}
		return nil
	}
	res.text = f.Text
	if kindOf(p) == kindMarkdown {
		if len(res.text) > maxMarkdownChars {
			res.kind = contentHint
			res.hint = hintTooLarge
			return nil
		}
		res.kind = contentMarkdown
	}
	return nil
}

func (m *Model) finishContent(s *session, c *fileContent, seq, epoch int, res contentResult, err error) {
	discard := func() {
		if res.tempDir != "" {
			_ = os.RemoveAll(res.tempDir)
		}
	}
	if c.seq != seq {
		discard()
		return
	}
	c.busy = false
	if s.content != c || c.saving || c.epoch != epoch {
		discard()
		return
	}
	if err != nil {
		discard()
		c.loading = false
		if c.ready {
			c.refErr = kit.ErrorText(err)
		} else {
			c.errMsg = kit.ErrorText(err)
		}
		m.bump(s)
		return
	}
	if res.unchanged {
		discard()
		c.loading = false
		c.refErr = ""
		if c.kind == contentText || c.kind == contentMarkdown {
			if c.conflict != nil && c.conflict.kept == "" {
				c.conflict = nil
			}
			if c.editTimer == nil && savePending(c) {
				m.scheduleSave(s, c)
			}
			m.loadDiffBase(s, c)
		}
		m.bump(s)
		return
	}
	prevReady := c.ready
	oldText, oldRev := c.text, c.rev
	c.loading = false
	c.errMsg = ""
	c.refErr = ""
	if res.fullPath != "" {
		c.fullPath = res.fullPath
	}
	if res.kind == contentHint && prevReady && c.editor != nil && c.editor.Buffer.Modified() {
		kept := ""
		if c.conflict != nil {
			kept = c.conflict.kept
		}
		c.conflict = &saveConflict{kept: kept}
		if res.hint != hintGone {
			reason := map[hintKind]string{hintTooLarge: "too-large", hintEncoding: "encoding", hintBinary: "binary"}[res.hint]
			c.conflict.disk = &fileTextFile{Rev: res.rev, ReadOnly: reason}
		}
		m.stopSaveTimer(c)
		m.keepFileDraft(s, c)
		m.bump(s)
		return
	}
	c.ready = true
	c.decodeErr = res.decodeErr
	c.kind = res.kind
	c.hint = res.hint
	c.fromImg = res.fromImage
	c.size = res.size
	c.text = res.text
	c.rev = res.rev
	c.encoding = res.encoding
	switch res.kind {
	case contentText:
		if c.mode < 0 || (c.mode == modePreview && c.preview == nil) {
			c.mode = modeSource
		}
		m.adoptText(s, c, res.text, res.rev, !prevReady, oldText, oldRev)
		if oldText != res.text {
			c.diffSeq++
			c.diffBaseLoaded = false
		}
		m.loadDiffBase(s, c)
		if savePending(c) {
			m.scheduleSave(s, c)
		}
	case contentMarkdown:
		if c.mode < 0 {
			c.mode = modePreview
		}
		m.adoptText(s, c, res.text, res.rev, !prevReady, oldText, oldRev)
		if savePending(c) {
			m.scheduleSave(s, c)
		}
	case contentImage:
		c.img = res.img
		c.imgW = res.imgW
		c.imgH = res.imgH
		c.editable = false
	case contentVideo:
		c.editable = false
		m.releaseMedia(c)
		c.mediaGen++
		player, verr := video.Open(res.videoPath)
		if verr != nil {
			discard()
			c.kind, c.hint = contentHint, hintBinary
			break
		}
		c.video, c.webDir = player, res.tempDir
	case contentPDF, contentAudio:
		c.editable = false
		m.releaseMedia(c)
		c.mediaGen++
		v, werr := m.openMediaWeb(res.videoPath)
		if werr != nil {
			discard()
			c.kind, c.hint = contentHint, hintBinary
			break
		}
		c.web, c.webDir = v, res.tempDir
	case contentHint, contentError:
		c.editable = false
		if res.hint == hintEncoding {
			key := m.fileDraftKey(s, c)
			if d := m.fileDrafts[key]; d != nil && d.encoding != "" && m.picked[key] == "" {
				m.picked[key] = d.encoding
				m.reloadContent(s, c, false)
			}
		}
	}
	m.applyReveal(s, c)
	m.bump(s)
}

func (m *Model) applyReveal(s *session, c *fileContent) bool {
	m.applyPlace(c)
	if c.revealLine <= 0 || !c.ready || c.editor == nil {
		return false
	}
	line := c.revealLine - 1
	c.revealLine = 0
	if c.kind == contentMarkdown && c.mode == modePreview {
		m.setContentMode(s, c, modeSource)
	}
	c.editor.GoTo(editor.Pos{Line: line})
	return true
}

func (m *Model) refreshContent(s *session) {
	c := s.content
	if c == nil || c.busy || c.saving || s.opened == "" {
		return
	}
	if c.fromImg && kindOf(c.path) != kindSVG {
		m.probeContentImage(s, c)
		return
	}
	m.reloadContent(s, c, true)
}

func (m *Model) probeContentImage(s *session, c *fileContent) {
	if c.busy {
		return
	}
	c.busy = true
	seq, epoch := c.seq, c.epoch
	id, p := s.id, c.path
	ready, rev, size := c.ready, c.rev, c.size
	var res contentResult
	m.async(func() error {
		var part filePartReply
		args := map[string]any{"taskId": id, "path": p, "offset": 0, "length": 1}
		if err := m.do("file.part", args, &part); err != nil {
			return err
		}
		if ready && rev != "" && part.Version == rev && part.Size == size {
			res.unchanged = true
			return nil
		}
		img, decodeFailed, err := m.loadImage(id, p)
		if err != nil {
			return err
		}
		res.fromImage = true
		res.size = img.size
		res.rev = img.version
		if decodeFailed {
			res.kind = contentError
			res.decodeErr = true
			return nil
		}
		res.kind = contentImage
		res.img, res.imgW, res.imgH = img.src, img.w, img.h
		return nil
	}, func(err error) {
		m.finishContent(s, c, seq, epoch, res, err)
	})
}

func (m *Model) reloadContentNow(s *session) {
	c := s.content
	if c == nil {
		return
	}
	if c.kind == contentError || !c.ready {
		c.ready = false
		c.loading = true
		c.kind = contentText
	}
	c.errMsg = ""
	c.decodeErr = false
	c.refErr = ""
	c.busy = false
	m.bump(s)
	m.reloadContent(s, c, false)
}
