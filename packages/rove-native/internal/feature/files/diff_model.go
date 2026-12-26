package files

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"strings"

	"github.com/egoist/mygo/ui/editor"
)

func (m *Model) ensureDiffFiles(s *session) {
	if s.diffBusy || s.diffLoaded {
		return
	}
	m.loadDiffFiles(s, false)
}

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
				s.chosen = ""
				s.diff = diffView{}
				m.bump(s)
				return
			}
			s.diffErr = errorText(err)
			m.bump(s)
			return
		}
		s.diffNotRepo = false
		s.diffErr = ""
		s.diffLoaded = true
		sig := diffSignature(reply.Base, reply.Files)
		changed := sig != s.diffSig
		s.diffSig = sig
		s.base = reply.Base
		s.diffRows = reply.Files
		s.fileStates = treeStates(reply.Files)
		m.reconcileChosen(s, changed)
		m.bump(s)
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

func sizeOf(v *int64) int64 {
	if v == nil {
		return -1
	}
	return *v
}

func noteFingerprint(n *diffNote) string {
	if n == nil {
		return ""
	}
	return fmt.Sprintf("%s|%s|%s|%s|%d|%d", n.Kind, n.From, n.To, n.Change, n.Added, n.Deleted)
}

func (m *Model) ensureChosen(s *session) {
	if !s.diffLoaded || s.chosen != "" {
		return
	}
	list := changedFiles(s.diffRows, s.scope.Peek())
	if len(list) == 0 {
		return
	}
	s.chosen = list[0].path
	s.diff = diffView{path: s.chosen}
	m.bump(s)
	m.requestChosenDiff(s, true)
}

func (m *Model) reconcileChosen(s *session, changed bool) {
	list := changedFiles(s.diffRows, s.scope.Peek())
	found := ""
	for _, f := range list {
		if f.path == s.chosen {
			found = s.chosen
			break
		}
	}
	if found == "" && len(list) > 0 {
		found = list[0].path
	}
	if found != s.chosen {
		s.chosen = found
		s.diff = diffView{path: found}
		m.bump(s)
		if found != "" {
			m.requestChosenDiff(s, true)
		}
		return
	}
	if found != "" && changed {
		m.requestChosenDiff(s, true)
	}
}

func (m *Model) selectChosen(s *session, p string) {
	if s.chosen == p {
		return
	}
	s.chosen = p
	s.diff = diffView{path: p}
	m.bump(s)
	if p != "" {
		m.requestChosenDiff(s, true)
	}
}

func (m *Model) nextChanged(s *session) {
	list := changedFiles(s.diffRows, s.scope.Peek())
	if len(list) < 2 {
		return
	}
	at := -1
	for i, f := range list {
		if f.path == s.chosen {
			at = i
			break
		}
	}
	m.selectChosen(s, list[(at+1+len(list))%len(list)].path)
}

func (m *Model) scopeChanged(s *session, v int) {
	list := changedFiles(s.diffRows, v)
	next := ""
	for _, f := range list {
		if f.path == s.chosen {
			next = s.chosen
			break
		}
	}
	if next == "" && len(list) > 0 {
		next = list[0].path
	}
	if next != s.chosen {
		s.chosen = next
		s.diff = diffView{path: next}
		m.bump(s)
		if next != "" {
			m.requestChosenDiff(s, true)
		}
		return
	}
	m.bump(s)
	if next != "" {
		m.requestChosenDiff(s, false)
	}
}

func (m *Model) wsChanged(s *session, _ bool) {
	m.requestChosenDiff(s, false)
}

func (m *Model) requestChosenDiff(s *session, force bool) {
	if s.chosen == "" {
		if s.diff.want != "" || s.diff.hasData {
			s.diff = diffView{}
			m.bump(s)
		}
		return
	}
	scopeArg := diffScopeArg(s.scope.Peek(), s.base)
	base := ""
	if scopeArg == "task" {
		base = s.base
	}
	ws := s.ws.Peek()
	key := s.chosen + "\x00" + scopeArg + "\x00" + base + "\x00" + fmt.Sprint(ws)
	d := &s.diff
	if d.want == key && (d.loading || (d.hasData && !force)) {
		return
	}
	s.seq++
	seq := s.seq
	if d.want != key || d.path != s.chosen {
		*d = diffView{path: s.chosen, want: key, seq: seq, loading: true}
	} else {
		d.seq = seq
		d.loading = true
	}
	m.bump(s)
	id, p := s.id, s.chosen
	var pd previewReply
	var parseErr error
	var patches []editor.FilePatch
	m.async(func() error {
		args := map[string]any{"taskId": id, "path": p, "scope": scopeArg}
		if base != "" {
			args["base"] = base
		}
		if ws {
			args["ignoreWhitespace"] = true
		}
		if err := m.do("diff.file", args, &pd); err != nil {
			return err
		}
		if pd.Kind == "diff" {
			patches, parseErr = editor.ParsePatch(pd.Text)
		}
		return nil
	}, func(err error) {
		m.finishChosenDiff(s, seq, key, pd, patches, parseErr, err)
	})
}

func (m *Model) finishChosenDiff(s *session, seq int, key string, pd previewReply, patches []editor.FilePatch, parseErr error, err error) {
	d := &s.diff
	if d.seq != seq || d.want != key {
		return
	}
	d.loading = false
	if err != nil {
		if d.hasData {
			d.refErr = errorText(err)
		} else {
			d.errMsg = errorText(err)
		}
		m.bump(s)
		return
	}
	if pd.Kind == "diff" && parseErr != nil {
		pd.Kind = "error"
		pd.Message = parseErr.Error()
	}
	hash := contentHash(pd.Kind, pd.Text, noteFingerprint(pd.Note), fmt.Sprintf("%v:%d", pd.Image, sizeOf(pd.SizeBytes)))
	if d.hasData && d.hash == hash && d.kind == pd.Kind {
		d.errMsg = ""
		d.refErr = ""
		m.bump(s)
		return
	}
	d.hasData = true
	d.kind = pd.Kind
	d.text = pd.Text
	d.note = pd.Note
	d.hash = hash
	d.errMsg = ""
	d.refErr = ""
	switch pd.Kind {
	case "diff":
		if len(patches) == 0 {
			d.kind = "empty"
			d.text = ""
			break
		}
		if d.diffState == nil || d.diffHash != hash || d.diffPath != d.path {
			st := &editor.DiffState{}
			st.SetPatch(patches[0])
			st.Layout = editor.DiffUnified
			st.Indicators = editor.DiffClassic
			st.Font = editor.Font{Size: 12}
			st.LineHeight = 1.4
			st.Theme = m.edTheme
			d.diffState = st
			d.diffHash = hash
			d.diffPath = d.path
		} else {
			d.diffState.Theme = m.edTheme
		}
	case "code":
		if d.codeState == nil || d.codePath != d.path {
			d.codeState = m.newCodeState(d.path, pd.Text, d.path)
			d.codePath = d.path
		} else {
			if d.codeState.Buffer.String() != pd.Text {
				d.codeState.Buffer.Reset(pd.Text)
			}
			d.codeState.Theme = m.edTheme
			d.codeState.Refresh()
		}
	}
	m.bump(s)
}

func (m *Model) refreshChosenDiff(s *session) {
	if s.chosen == "" || s.diff.loading {
		return
	}
	m.requestChosenDiff(s, true)
}
