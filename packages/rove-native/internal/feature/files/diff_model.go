package files

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"rove-native/internal/kit"
	"strings"
)

func (m *Model) ensureDiffFiles(s *session) {
	if s.diffBusy || s.diffLoaded {
		return
	}
	m.loadDiffFiles(s, false)
}

// loadDiffFiles loads the changed-file list: file states for the Files tree
// and the session base, and a change in it refreshes the whole-tree document.
func (m *Model) loadDiffFiles(s *session, force bool) {
	if s.diffBusy {
		return
	}
	s.diffBusy = true
	id := s.id
	var reply diffFilesReply
	m.async(func() error {
		args := map[string]any{"taskId": id}
		if force {
			args["refresh"] = true
		}
		return m.do("diff.files", args, &reply)
	}, func(err error) {
		s.diffBusy = false
		if err != nil {
			if strings.Contains(strings.ToLower(err.Error()), "not a git repository") {
				s.diffNotRepo = true
				s.diffErr = ""
				s.diffLoaded = true
				s.diffRows = nil
				s.base = ""
				s.diffSig = ""
				s.fileStates = map[string]fileState{}
				s.doc = docView{}
				s.docSig = ""
				m.pruneStates(s)
				m.bump(s)
				return
			}
			s.diffErr = kit.ErrorText(err)
			m.bump(s)
			return
		}
		wasNotRepo := s.diffNotRepo
		s.diffNotRepo = false
		s.diffErr = ""
		s.diffLoaded = true
		sig := diffSignature(reply.Base, reply.Files)
		changed := sig != s.diffSig
		s.diffSig = sig
		s.base = reply.Base
		s.diffRows = reply.Files
		s.fileStates = treeStates(reply.Files)
		m.ensureOverlap(s)
		m.bump(s)
		if s.doc.kind == "" || wasNotRepo {
			m.requestDoc(s, false)
		} else if changed && sig != s.docSig {
			m.requestDoc(s, true)
		}
	})
}

func diffSignature(base string, rows []diffFileRow) string {
	h := sha256.New()
	h.Write([]byte(base))
	for _, r := range rows {
		fmt.Fprintf(h, "\x00%s\x00%s\x00%s\x00%v\x00%v", r.Path, r.Scope, r.Status, ptrOf(r.Added), ptrOf(r.Deleted))
		if r.Committed != nil {
			fmt.Fprintf(h, "\x00c%s\x00%v\x00%v", r.Committed.Status, ptrOf(r.Committed.Added), ptrOf(r.Committed.Deleted))
		}
	}
	return hex.EncodeToString(h.Sum(nil))[:16]
}

func ptrOf(v *int) string {
	if v == nil {
		return "-"
	}
	return fmt.Sprint(*v)
}
