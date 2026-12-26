package files

import "slices"
import "strings"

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
		if err != nil {
			s.filesErr = errorText(err)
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
			if s.treeSel == "" || !slices.Contains(s.files, s.treeSel) {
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
	if s.opened == p && s.content != nil {
		return
	}
	if s.query.Peek() != "" {
		s.query.Set("")
	}
	if s.content != nil {
		m.keepFileDraft(s, s.content)
		m.stopSaveTimer(s.content)
	}
	s.opened = p
	s.treeSel = p
	rememberFile(s, p)
	for _, dir := range foldersAbove(p) {
		s.expanded[dir] = true
	}
	c := &fileContent{path: p, loading: true, mode: -1}
	s.content = c
	m.bump(s)
	m.reloadContent(s, c, false)
}

func (m *Model) closeFile(s *session) {
	if s.content != nil {
		m.keepFileDraft(s, s.content)
		m.stopSaveTimer(s.content)
	}
	s.opened = ""
	s.content = nil
	m.bump(s)
}

func (m *Model) queryChanged(s *session, q string) {
	s.searchSeq++
	seq := s.searchSeq
	if s.searchCancel != nil {
		s.searchCancel()
		s.searchCancel = nil
	}
	if strings.TrimSpace(q) == "" {
		s.searchHits = nil
		s.searchErr = ""
		s.searchLoading = false
		m.bump(s)
		return
	}
	s.searchHits = nil
	s.searchErr = ""
	s.searchLoading = true
	m.bump(s)
	run := func() { m.startSearch(s, q, seq, false) }
	if m.ctx != nil {
		s.searchCancel = m.ctx.After(searchDebounce, run)
	} else {
		run()
	}
}

func (m *Model) startSearch(s *session, q string, seq int, ignored bool) {
	id := s.id
	var reply findReply
	m.async(func() error {
		args := map[string]any{"taskId": id, "query": q}
		if ignored {
			args["ignored"] = true
		}
		return m.do("files.find", args, &reply)
	}, func(err error) {
		if seq != s.searchSeq || s.query.Peek() != q {
			return
		}
		if err != nil {
			s.searchLoading = false
			s.searchErr = errorText(err)
			m.bump(s)
			return
		}
		s.searchHits = reply.Hits
		s.searchErr = ""
		if reply.More && !ignored {
			s.searchLoading = true
			m.bump(s)
			m.startSearch(s, q, seq, true)
			return
		}
		s.searchLoading = false
		m.bump(s)
	})
}
