package files

import (
	"rove-native/internal/kit"
	"slices"
	"strings"
)

func (m *Model) ensureTree(s *session) {
	if s.filesBusy || s.filesState == loadReady {
		return
	}
	m.loadTree(s, false)
}

func (m *Model) loadTree(s *session, force bool) {
	if s.filesBusy {
		return
	}
	s.filesBusy = true
	if s.filesState != loadReady {
		s.filesState = loadLoading
		s.filesErr = ""
		m.bump(s)
	}
	id := s.id
	known := s.filesKey
	var reply filesListReply
	var idx treeIndex
	m.async(func() error {
		args := map[string]any{"taskId": id}
		if force {
			args["refresh"] = true
		} else if known != "" {
			args["known"] = known
		}
		if err := m.do("files.list", args, &reply); err != nil {
			return err
		}
		if !reply.Unchanged {
			idx = buildTreeIndex(reply.Files)
		}
		return nil
	}, func(err error) {
		s.filesBusy = false
		s.filesGone = goneMessage(err)
		if err != nil {
			s.filesErr = kit.ErrorText(err)
			if s.filesState != loadReady {
				s.filesState = loadFailed
			}
			m.bump(s)
			return
		}
		s.filesErr = ""
		s.filesState = loadReady
		if reply.Root != "" {
			s.root = reply.Root
		}
		if !reply.Unchanged {
			s.files = reply.Files
			s.filesTrunc = reply.Truncated
			s.filesKey = reply.ReplyKey
			s.index = idx
			if s.treeSel == "" || !treeHas(s, s.treeSel) {
				s.treeSel = ""
				if len(idx[""]) > 0 {
					s.treeSel = idx[""][0].path
				}
			}
		}
		m.bump(s)
	})
}

func (m *Model) toggleTreeOpen(s *session) {
	s.treeOpen = !s.treeOpen
	m.bump(s)
}

func (m *Model) foldTree(s *session) {
	if len(s.expanded) == 0 {
		return
	}
	clear(s.expanded)
	m.bump(s)
}

func (m *Model) clickTree(s *session, row treeRow) {
	s.treeSel = row.path
	if row.dir {
		if s.expanded[row.path] {
			delete(s.expanded, row.path)
		} else {
			s.expanded[row.path] = true
		}
		m.bump(s)
		return
	}
	m.openFile(s, row.path)
}

func (m *Model) openFile(s *session, p string) {
	if c := s.content; s.opened == p && c != nil {
		if c.errMsg != "" || c.refErr != "" || c.kind == contentError {
			m.reloadContentNow(s)
		}
		return
	}
	m.release(s, s.content)
	s.opened = p
	s.treeSel = p
	m.rememberFile(s, p)
	for _, dir := range foldersAbove(p) {
		s.expanded[dir] = true
	}
	c := &fileContent{path: p, loading: true, mode: -1}
	if m.reg != nil {
		if pv, ok := m.reg.PreviewFor(p); ok {
			c.preview = &pv
			c.mode = modePreview
		}
	}
	if mode, ok := m.modes[m.fileDraftKey(s, c)]; ok {
		c.mode = mode
	}
	c.placeLine = m.places[m.fileDraftKey(s, c)]
	s.content = c
	m.bump(s)
	m.reloadContent(s, c, false)
}

func (m *Model) closeFile(s *session) {
	m.release(s, s.content)
	s.opened = ""
	s.content = nil
	m.bump(s)
}

func treeHas(s *session, p string) bool {
	return len(s.index[p]) > 0 || slices.Contains(s.files, p) || slices.Contains(s.files, p+"/")
}

func (m *Model) queryChanged(s *session, q string) {
	s.searchSeq++
	seq := s.searchSeq
	if s.searchCancel != nil {
		s.searchCancel()
		s.searchCancel = nil
	}
	if strings.TrimSpace(q) == "" {
		s.contentHits = nil
		s.contentEnd = nil
		s.contentErr = ""
		s.contentRunning = false
		s.searchErr = ""
		s.searchLoading = false
		s.searchHits = nil
		m.bump(s)
		return
	}
	s.contentHits = nil
	s.contentEnd = nil
	s.contentErr = ""
	s.contentRunning = true
	m.bump(s)
	run := func() { m.runContentSearch(s, q, seq) }
	if m.ctx != nil {
		s.searchCancel = m.ctx.After(searchDebounce, run)
	} else {
		run()
	}
}
