package routines

import (
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

type formField struct {
	key any
	get func() any
	set func(any)
}

func signalField[T comparable](s *ui.Signal[T]) formField {
	return formField{s, func() any { return s.Peek() }, func(v any) { s.Set(v.(T)) }}
}

func (m *Model) formFields() []formField {
	fields := []formField{{&m.repoTouched, func() any { return m.repoTouched }, func(v any) { m.repoTouched = v.(bool) }}, signalField(m.FormDays)}
	for _, s := range []*ui.Signal[string]{
		m.FormName, m.FormPrompt, m.FormRepo, m.FormTargetTask, m.FormTargetTab, m.FormMode, m.FormKind, m.FormTime,
		m.FormDay, m.FormInterval, m.FormSchedule, m.FormEventKind, m.FormEventFilter, m.FormEngine, m.FormModel, m.FormEffort,
	} {
		fields = append(fields, signalField(s))
	}
	return fields
}

func changed[T comparable](m *Model, s *ui.Signal[T]) bool { return m.formInit[s] != any(s.Peek()) }

func (m *Model) writeFailed(text string, err error, refresh func()) string {
	if !kit.Uncertain(err) {
		return text
	}
	refresh()
	return i18n.Peek("routines.maybeDone") + " " + text
}

func (m *Model) keepForm() {
	if m.formKey == "" {
		return
	}
	edits := map[any]any{}
	for _, f := range m.formFields() {
		if v := f.get(); v != m.formInit[f.key] {
			edits[f.key] = v
		}
	}
	if len(edits) > 0 {
		m.drafts[m.formKey] = edits
	} else {
		delete(m.drafts, m.formKey)
	}
}

func (m *Model) restoreForm(key string) {
	m.formKey, m.formInit = key, map[any]any{}
	for _, f := range m.formFields() {
		m.formInit[f.key] = f.get()
		if v, ok := m.drafts[key][f.key]; ok {
			f.set(v)
		}
	}
}

func (m *Model) dropForm(key string) {
	delete(m.drafts, key)
	if m.formKey == key {
		m.formKey = ""
	}
}

func (m *Model) CancelComposer() {
	key := m.formKey
	m.keepForm()
	edits := m.drafts[key]
	m.dropForm(key)
	m.CloseComposer()
	if edits == nil {
		return
	}
	kit.ToastAction(m.ctx, "", i18n.Peek("routines.dropped"), i18n.Peek("routines.restore"), func() {
		if m.drafts[key] == nil {
			m.drafts[key] = edits
		}
		if m.ComposerOpen.Peek() {
			return
		}
		if key == "new" {
			m.OpenCreate()
		} else if auto, ok := m.routineByID(strings.TrimPrefix(key, "edit:")); ok {
			m.OpenEdit(auto)
		}
	})
}
