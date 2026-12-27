package connectors

import (
	"context"
	"sync"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

var models = map[*state.App]*model{}

func modelFor(app *state.App) *model {
	if m, ok := models[app]; ok {
		return m
	}
	m := &model{
		app:              app,
		request:          app.Client.Request,
		post:             app.Post,
		loading:          map[string]bool{},
		pending:          map[string]bool{},
		Selected:         ui.NewSignal(""),
		Flash:            ui.NewSignal(""),
		Late:             ui.NewSignal(false),
		Placed:           ui.NewSignal(false),
		Github:           ui.NewSignalFunc(ghView{}, nil),
		Phones:           ui.NewSignalFunc(phoneView{}, nil),
		Chats:            ui.NewSignalFunc(chatView{}, nil),
		E2B:              ui.NewSignalFunc(e2bView{}, nil),
		Machines:         ui.NewSignalFunc(machinesView{Probes: map[string]githubProbe{}}, nil),
		Inbox:            ui.NewSignalFunc(inboxView{}, nil),
		MCP:              ui.NewSignalFunc(mcpView{}, nil),
		E2BKey:           ui.NewSignal(""),
		ChatAllowDraft:   ui.NewSignal(""),
		ChatToneDraft:    ui.NewSignal(""),
		ChatEditing:      ui.NewSignal(""),
		BotConfirm:       ui.NewSignalFunc[*chatBotConfirm](nil, nil),
		InboxNewName:     ui.NewSignal(""),
		InboxNewAgent:    ui.NewSignal(false),
		InboxNewOpen:     ui.NewSignal(false),
		InboxNewIcon:     ui.NewSignal("inbox"),
		InboxNewHook:     ui.NewSignal(""),
		InboxNewDest:     ui.NewSignal(""),
		InboxNewRate:     ui.NewSignal("2/s"),
		InboxNewBurst:    ui.NewSignal("5"),
		InboxNewExpiry:   ui.NewSignal(""),
		InboxNewBusy:     ui.NewSignal(false),
		InboxNewError:    ui.NewSignal(""),
		InboxNewRoutines: ui.NewSignalFunc([]routineOption(nil), nil),
		InboxSecret:      ui.NewSignalFunc[*inboxCreated](nil, nil),
		InboxHookMade:    ui.NewSignalFunc[*webhookMade](nil, nil),
		InboxHookMode:    ui.NewSignal("github"),
		ChatBotPick:      ui.NewSignal(""),
		MCPEnabled:       ui.NewSignal(false),
		MCPMode:          ui.NewSignal("standard"),

		MachineAddOpen:     ui.NewSignal(false),
		MachineAddTarget:   ui.NewSignal(""),
		MachineAddBusy:     ui.NewSignal(false),
		MachineAddError:    ui.NewSignal(""),
		MachineHostKeyOpen: ui.NewSignal(false),
		MachineHostKey:     ui.NewSignalFunc[*machineAddStep](nil, nil),
		MachineRenameOpen:  ui.NewSignal(false),
		MachineRenameID:    ui.NewSignal(""),
		MachineRenameName:  ui.NewSignal(""),
		MachineRenameBusy:  ui.NewSignal(false),
		MachineRenameError: ui.NewSignal(""),
		MachineRemoveOpen:  ui.NewSignal(false),
		MachineRemoveID:    ui.NewSignal(""),
		MachineRemoveName:  ui.NewSignal(""),
		MachineRemoveBusy:  ui.NewSignal(false),
		MachineRemoveError: ui.NewSignal(""),

		InboxBindOpen:      ui.NewSignal(false),
		InboxBindID:        ui.NewSignal(""),
		InboxBindName:      ui.NewSignal(""),
		InboxBindPick:      ui.NewSignal(""),
		InboxBindBusy:      ui.NewSignal(false),
		InboxBindError:     ui.NewSignal(""),
		InboxEditOpen:      ui.NewSignal(false),
		InboxEditID:        ui.NewSignal(""),
		InboxEditName:      ui.NewSignal(""),
		InboxEditIcon:      ui.NewSignal("inbox"),
		InboxEditBusy:      ui.NewSignal(false),
		InboxEditError:     ui.NewSignal(""),
		InboxHookOpen:      ui.NewSignal(false),
		InboxHookID:        ui.NewSignal(""),
		InboxHookName:      ui.NewSignal(""),
		InboxHookBusy:      ui.NewSignal(false),
		InboxHookError:     ui.NewSignal(""),
		InboxHookAgentOnly: ui.NewSignal(false),
		InboxSecretOpen:    ui.NewSignal(false),
		InboxHookMadeOpen:  ui.NewSignal(false),
	}
	models[app] = m
	m.watchBridge()
	return m
}

type model struct {
	app     *state.App
	reg     *feature.Registry
	mu      sync.Mutex
	request func(context.Context, string, any, any) error
	post    func(func())

	loading map[string]bool
	pending map[string]bool

	ctx        *ui.Context
	started    bool
	flashAt    func()
	flashClear func()
	pollKind   string
	pollCancel func()

	Selected *ui.Signal[string]
	Flash    *ui.Signal[string]
	Late     *ui.Signal[bool]
	Placed   *ui.Signal[bool]

	Github   *ui.Signal[ghView]
	Phones   *ui.Signal[phoneView]
	Chats    *ui.Signal[chatView]
	E2B      *ui.Signal[e2bView]
	Machines *ui.Signal[machinesView]
	Inbox    *ui.Signal[inboxView]
	MCP      *ui.Signal[mcpView]

	E2BKey           *ui.Signal[string]
	ChatAllowDraft   *ui.Signal[string]
	ChatToneDraft    *ui.Signal[string]
	ChatEditing      *ui.Signal[string]
	BotConfirm       *ui.Signal[*chatBotConfirm]
	InboxNewName     *ui.Signal[string]
	InboxNewAgent    *ui.Signal[bool]
	InboxNewOpen     *ui.Signal[bool]
	InboxNewIcon     *ui.Signal[string]
	InboxNewHook     *ui.Signal[string]
	InboxNewDest     *ui.Signal[string]
	InboxNewRate     *ui.Signal[string]
	InboxNewBurst    *ui.Signal[string]
	InboxNewExpiry   *ui.Signal[string]
	InboxNewBusy     *ui.Signal[bool]
	InboxNewError    *ui.Signal[string]
	InboxNewRoutines *ui.Signal[[]routineOption]
	InboxSecret      *ui.Signal[*inboxCreated]
	InboxHookMade    *ui.Signal[*webhookMade]
	InboxHookMode    *ui.Signal[string]
	ChatBotPick      *ui.Signal[string]
	MCPEnabled       *ui.Signal[bool]
	MCPMode          *ui.Signal[string]

	MachineAddOpen     *ui.Signal[bool]
	MachineAddTarget   *ui.Signal[string]
	MachineAddBusy     *ui.Signal[bool]
	MachineAddError    *ui.Signal[string]
	MachineHostKeyOpen *ui.Signal[bool]
	MachineHostKey     *ui.Signal[*machineAddStep]
	MachineRenameOpen  *ui.Signal[bool]
	MachineRenameID    *ui.Signal[string]
	MachineRenameName  *ui.Signal[string]
	MachineRenameBusy  *ui.Signal[bool]
	MachineRenameError *ui.Signal[string]
	MachineRemoveOpen  *ui.Signal[bool]
	MachineRemoveID    *ui.Signal[string]
	MachineRemoveName  *ui.Signal[string]
	MachineRemoveBusy  *ui.Signal[bool]
	MachineRemoveError *ui.Signal[string]

	InboxBindOpen      *ui.Signal[bool]
	InboxBindID        *ui.Signal[string]
	InboxBindName      *ui.Signal[string]
	InboxBindPick      *ui.Signal[string]
	InboxBindBusy      *ui.Signal[bool]
	InboxBindError     *ui.Signal[string]
	InboxEditOpen      *ui.Signal[bool]
	InboxEditID        *ui.Signal[string]
	InboxEditName      *ui.Signal[string]
	InboxEditIcon      *ui.Signal[string]
	InboxEditBusy      *ui.Signal[bool]
	InboxEditError     *ui.Signal[string]
	InboxHookOpen      *ui.Signal[bool]
	InboxHookID        *ui.Signal[string]
	InboxHookName      *ui.Signal[string]
	InboxHookBusy      *ui.Signal[bool]
	InboxHookError     *ui.Signal[string]
	InboxHookAgentOnly *ui.Signal[bool]
	InboxSecretOpen    *ui.Signal[bool]
	InboxHookMadeOpen  *ui.Signal[bool]
}
