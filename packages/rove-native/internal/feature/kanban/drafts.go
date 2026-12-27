package kanban

import "strconv"

type formDraft struct{ title, body string }

func draftKey(repo string, issue Issue, create bool) string {
	if create {
		return repo + "#new"
	}
	return repo + "#" + strconv.Itoa(issue.ID)
}

func (m *Model) openForm(repo string, issue Issue, create bool) {
	m.drawerRepo = repo
	m.drawerKey = draftKey(repo, issue, create)
	m.drawerBase = formDraft{issue.Title, issue.Body}
	d, ok := m.drafts[m.drawerKey]
	if !ok {
		d = m.drawerBase
	}
	m.FormTitle.Set(d.title)
	m.FormBody.Set(d.body)
	m.drawerLive = true
}

func (m *Model) stashForm() {
	d := formDraft{m.FormTitle.Peek(), m.FormBody.Peek()}
	if d == m.drawerBase {
		delete(m.drafts, m.drawerKey)
		return
	}
	m.drafts[m.drawerKey] = d
}

func (m *Model) attachToDraft(key string, base formDraft, paths []string) {
	d, ok := m.drafts[key]
	if !ok {
		d = base
	}
	for _, path := range paths {
		d.body = appendPlaceholder(d.body, path)
	}
	if len(paths) > 0 {
		m.drafts[key] = d
	}
}
