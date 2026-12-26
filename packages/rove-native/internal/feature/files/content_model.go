package files

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo/ui/editor"
	"github.com/egoist/mygo/ui/video"
)

func (m *Model) reloadContent(s *session, c *fileContent, useKnown bool) {
	if c.busy {
		return
	}
	c.busy = true
	c.seq++
	seq := c.seq
	if !c.ready {
		c.loading = true
	}
	id, p := s.id, c.path
	known := ""
	if useKnown && c.ready {
		known = c.rev
	}
	kind := kindOf(p)
	var res contentResult
	root := s.root
	m.async(func() error {
		if (kind == kindVideo || kind == kindPDF || kind == kindAudio) && root != "" && !strings.HasPrefix(p, "/") {
			local := filepath.Join(root, p)
			if st, err := os.Stat(local); err == nil && !st.IsDir() {
				switch kind {
				case kindVideo:
					res.kind = contentVideo
				case kindPDF:
					res.kind = contentPDF
				default:
					res.kind = contentAudio
				}
				res.videoPath = local
				res.size = st.Size()
				return nil
			}
		}
		if kind == kindImage || kind == kindSVG {
			img, decodeFailed, err := m.loadImage(id, p)
			if err != nil {
				if kind == kindSVG {
					return m.readText(id, p, known, &res)
				}
				return err
			}
			if decodeFailed {
				if kind == kindSVG {
					return m.readText(id, p, known, &res)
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
		return m.readText(id, p, known, &res)
	}, func(err error) {
		m.finishContent(s, c, seq, res, err)
	})
}

func (m *Model) readText(id, p, known string, res *contentResult) error {
	res.kind = contentText
	res.hint = hintNone
	res.fromImage = false
	res.text = ""
	var reply fileTextReply
	args := map[string]any{"taskId": id, "path": p}
	if known != "" {
		args["known"] = known
	}
	if err := m.do("files.text", args, &reply); err != nil {
		return err
	}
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
	if f.ReadOnly != "" {
		res.kind = contentHint
		switch f.ReadOnly {
		case "binary":
			res.hint = hintBinary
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
		return nil
	}
	res.kind = contentText
	return nil
}

func (m *Model) finishContent(s *session, c *fileContent, seq int, res contentResult, err error) {
	c.busy = false
	if s.content != c || c.seq != seq {
		return
	}
	if err != nil {
		c.loading = false
		if c.ready {
			c.refErr = errorText(err)
		} else {
			c.errMsg = errorText(err)
		}
		m.bump(s)
		return
	}
	if res.unchanged {
		c.loading = false
		if c.ready {
			c.refErr = ""
		}
		m.bump(s)
		return
	}
	prevReady := c.ready
	oldText, oldRev := c.text, c.rev
	c.loading = false
	c.ready = true
	c.errMsg = ""
	c.refErr = ""
	c.decodeErr = res.decodeErr
	c.kind = res.kind
	c.hint = res.hint
	c.fromImg = res.fromImage
	c.size = res.size
	c.text = res.text
	c.rev = res.rev
	switch res.kind {
	case contentText:
		if c.mode < 0 || (c.mode == modePreview && c.preview == nil) {
			c.mode = modeSource
		}
		m.adoptText(s, c, res.text, res.rev, !prevReady, oldText, oldRev)
		m.loadDiffBase(s, c)
		if c.mode == modeEdit && c.editor != nil && c.editor.Buffer.Modified() && c.conflict == nil {
			m.scheduleSave(s, c)
		}
	case contentMarkdown:
		if c.mode < 0 {
			c.mode = modePreview
		}
		m.adoptText(s, c, res.text, res.rev, !prevReady, oldText, oldRev)
		if c.mode == modeEdit && c.editor != nil && c.editor.Buffer.Modified() && c.conflict == nil {
			m.scheduleSave(s, c)
		}
	case contentImage:
		c.img = res.img
		c.imgW = res.imgW
		c.imgH = res.imgH
		c.editable = false
	case contentVideo:
		c.editable = false
		player, verr := video.Open(res.videoPath)
		if verr != nil {
			c.kind = contentHint
			c.hint = hintBinary
			c.video = nil
			break
		}
		if c.video != nil {
			c.video.Close()
		}
		c.video = player
	case contentPDF, contentAudio:
		c.editable = false
		v, dir, werr := m.openMediaWeb(res.videoPath, res.kind)
		if werr != nil {
			c.kind = contentHint
			c.hint = hintBinary
			break
		}
		if c.web != nil {
			m.views.Destroy(c.web)
		}
		if c.webDir != "" {
			_ = os.RemoveAll(c.webDir)
		}
		c.web, c.webDir = v, dir
		c.kind = res.kind
	case contentHint, contentError:
		c.editable = false
	}
	if c.revealLine > 0 && c.editor != nil {
		line := c.revealLine - 1
		if line < 0 {
			line = 0
		}
		c.editor.GoTo(editor.Pos{Line: line})
		c.revealLine = 0
	}
	m.bump(s)
}

func (m *Model) refreshContent(s *session) {
	c := s.content
	if c == nil || c.busy || s.opened == "" {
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
	seq := c.seq
	id, p := s.id, c.path
	var res contentResult
	m.async(func() error {
		var part filePartReply
		args := map[string]any{"taskId": id, "path": p, "offset": 0, "length": 1}
		if err := m.do("file.part", args, &part); err != nil {
			return err
		}
		if c.ready && c.rev != "" && part.Version == c.rev && part.Size == c.size {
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
		m.finishContent(s, c, seq, res, err)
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
	m.bump(s)
	m.reloadContent(s, c, false)
}
