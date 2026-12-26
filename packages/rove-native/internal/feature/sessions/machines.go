package sessions

import (
	"context"
	"log"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

const machinesPoll = 10 * time.Second

type machineInfo struct {
	Alias     string `json:"alias"`
	HostLabel string `json:"hostLabel"`
	State     string `json:"state"`
	Version   string `json:"version"`
}

func reachability(tasks []bridge.TaskRow) string {
	var marks []string
	for _, t := range tasks {
		if t.Machine == nil {
			continue
		}
		mark := t.Machine.ID
		if t.Machine.Stale {
			mark += ":stale"
		}
		if !slices.Contains(marks, mark) {
			marks = append(marks, mark)
		}
	}
	return strings.Join(marks, ",")
}

func watchMachines(app *state.App, c *ui.Context) *ui.Signal[[]machineInfo] {
	rows := ui.NewSignalFunc([]machineInfo(nil), slices.Equal)
	hidden := c.WindowHidden()
	ui.Watch(func() string {
		if app.Conn.Get().Status != state.Open || !app.SidebarOpen.Get() || hidden.Get() {
			return ""
		}
		return "on:" + reachability(app.Tasks.Get())
	}, func(on, _ string) {
		if on == "" {
			return
		}
		ctx, stop := context.WithCancel(context.Background())
		ui.OnCleanup(stop)
		go pollMachines(ctx, app, rows)
	})
	return rows
}

func pollMachines(ctx context.Context, app *state.App, rows *ui.Signal[[]machineInfo]) {
	tick := time.NewTicker(machinesPoll)
	defer tick.Stop()
	for {
		loadMachines(ctx, app, rows)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func loadMachines(ctx context.Context, app *state.App, rows *ui.Signal[[]machineInfo]) {
	call, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	var reply struct {
		Machines []machineInfo `json:"machines"`
	}
	if err := app.Client.Request(call, "machines.list", map[string]any{}, &reply); err != nil {
		if ctx.Err() == nil {
			log.Printf("[rove-native] machines.list: %v", err)
		}
		return
	}
	app.Post(func() { rows.Set(reply.Machines) })
}

func findMachine(rows []machineInfo, alias string) (machineInfo, bool) {
	for _, row := range rows {
		if row.Alias == alias {
			return row, true
		}
	}
	return machineInfo{}, false
}

func machineOffline(rows []machineInfo, t bridge.TaskRow) bool {
	if t.Machine == nil {
		return false
	}
	row, ok := findMachine(rows, t.Machine.ID)
	return ok && row.State != "online"
}

func machineStateWord(status string) string {
	switch status {
	case "connecting":
		return i18n.T("sessions.machineConnecting")
	case "unsupported":
		return i18n.T("sessions.machineUnsupported")
	case "mismatch":
		return i18n.T("sessions.machineMismatch")
	default:
		return i18n.T("sessions.machineOffline")
	}
}

func cloudLabel(rows []machineInfo, t bridge.TaskRow) string {
	alias, fallback := t.WorkspaceOn, t.WorkspaceOn
	if t.Machine != nil {
		alias, fallback = t.Machine.ID, t.Machine.Label
	}
	if alias == "" {
		return ""
	}
	if fallback == "" {
		fallback = alias
	}
	runsOn := func(host string) string {
		return strings.ReplaceAll(i18n.T("sessions.machineRunsOn"), "{host}", host)
	}
	row, ok := findMachine(rows, alias)
	if !ok {
		return runsOn(fallback)
	}
	host := alias
	if row.HostLabel != "" && row.HostLabel != alias {
		host += " (" + row.HostLabel + ")"
	}
	word := machineStateWord(row.State)
	switch {
	case row.State == "online":
		return runsOn(host)
	case row.State == "mismatch" && row.Version != "":
		return runsOn(host) + " · ⚠ v" + row.Version + " (" + word + ")"
	case row.State == "mismatch":
		return runsOn(host) + " · ⚠ " + word
	}
	return runsOn(host) + " · " + word
}

func cloudMark(app *state.App, label func() string) {
	ui.Show(func() bool { return label() != "" }, func() {
		ui.Box().Style(s.NoShrink(true), s.Align(s.Center), s.Justify(s.Center)).
			Role(ui.RoleImage).Label(label).Tooltip(label).
			TooltipPlacement(ui.Placement{Side: ui.SideRight, Align: s.Center, Offset: 6}).Children(func() {
			icons.Icon("cloud").Style(
				s.Width(14), s.Height(14),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		})
	}, func() {})
}
