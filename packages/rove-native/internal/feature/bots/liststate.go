package bots

import (
	"github.com/egoist/mygo/ui"

	"rove-native/internal/state"
)

type listState struct {
	browsing    *ui.Signal[bool]
	roles       *ui.Signal[[]listRole]
	rolesFailed *ui.Signal[bool]
	rolesAsked  bool
	picked      *ui.Signal[string]

	ask     *ui.Signal[*listAsk]
	askOpen *ui.Signal[bool]

	form   listNewForm
	role   listRoleForm
	rename listRenameForm
	look   listLookForm
	queue  map[string]*listLookQueue
}

var listStates = map[*Model]*listState{}

func listFor(m *Model) *listState {
	l := listStates[m]
	if l == nil {
		l = &listState{
			browsing:    ui.NewSignal(false),
			roles:       ui.NewSignalFunc([]listRole(nil), nil),
			rolesFailed: ui.NewSignal(false),
			picked:      ui.NewSignal(""),
			ask:         ui.NewSignalFunc((*listAsk)(nil), nil),
			askOpen:     ui.NewSignal(false),
			queue:       map[string]*listLookQueue{},
		}
		l.form.init()
		l.role.init()
		l.rename.init()
		l.look.init()
		listStates[m] = l
	}
	return l
}

func listBind(app *state.App, m *Model) *listState {
	if c := ui.Current(); c != nil {
		m.ctx = c
	}
	l := listFor(m)
	if !app.IsOpen() {
		l.rolesAsked = false
	} else if !l.rolesAsked {
		l.rolesAsked = true
		listLoadRoles(app, m)
	}
	return l
}
