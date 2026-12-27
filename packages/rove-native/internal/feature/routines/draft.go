package routines

type formDraft struct {
	name, prompt, repo, targetTask, targetTab     string
	mode, kind, time, day, interval, schedule     string
	eventKind, eventFilter, engine, model, effort string
	days                                          int
	repoTouched                                   bool
}

func (m *Model) readForm() formDraft {
	return formDraft{
		name: m.FormName.Peek(), prompt: m.FormPrompt.Peek(), repo: m.FormRepo.Peek(),
		targetTask: m.FormTargetTask.Peek(), targetTab: m.FormTargetTab.Peek(),
		mode: m.FormMode.Peek(), kind: m.FormKind.Peek(), time: m.FormTime.Peek(), day: m.FormDay.Peek(),
		interval: m.FormInterval.Peek(), schedule: m.FormSchedule.Peek(),
		eventKind: m.FormEventKind.Peek(), eventFilter: m.FormEventFilter.Peek(),
		engine: m.FormEngine.Peek(), model: m.FormModel.Peek(), effort: m.FormEffort.Peek(),
		days: m.FormDays.Peek(), repoTouched: m.repoTouched,
	}
}

func (m *Model) keepForm() {
	if m.formKey == "" {
		return
	}
	if now := m.readForm(); now != m.formInit {
		m.drafts[m.formKey] = now
	} else {
		delete(m.drafts, m.formKey)
	}
}

func (m *Model) restoreForm(key string) {
	m.formKey, m.formInit = key, m.readForm()
	d, ok := m.drafts[key]
	if !ok {
		return
	}
	m.repoTouched = d.repoTouched
	m.FormName.Set(d.name)
	m.FormPrompt.Set(d.prompt)
	m.FormRepo.Set(d.repo)
	m.FormTargetTask.Set(d.targetTask)
	m.FormTargetTab.Set(d.targetTab)
	m.FormMode.Set(d.mode)
	m.FormKind.Set(d.kind)
	m.FormTime.Set(d.time)
	m.FormDay.Set(d.day)
	m.FormDays.Set(d.days)
	m.FormInterval.Set(d.interval)
	m.FormSchedule.Set(d.schedule)
	m.FormEventKind.Set(d.eventKind)
	m.FormEventFilter.Set(d.eventFilter)
	m.FormEngine.Set(d.engine)
	m.FormModel.Set(d.model)
	m.FormEffort.Set(d.effort)
}

func (m *Model) dropForm(key string) {
	delete(m.drafts, key)
	if m.formKey == key {
		m.formKey = ""
	}
}

func (m *Model) CancelComposer() {
	m.dropForm(m.formKey)
	m.CloseComposer()
}
