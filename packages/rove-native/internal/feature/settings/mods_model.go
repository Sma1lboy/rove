package settings

import (
	"context"
	"encoding/json"
	"net/url"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const (
	flowRef           = "sma1lboy/rove-mods/github-flow"
	flowID            = "rove.github-flow"
	modInstallTimeout = 15 * time.Minute
	modCallTimeout    = time.Minute
)

type modRow struct {
	ID          string          `json:"id"`
	Name        string          `json:"name"`
	Description string          `json:"description"`
	Icon        string          `json:"icon"`
	Version     string          `json:"version"`
	Enabled     bool            `json:"enabled"`
	Linked      bool            `json:"linked"`
	PlatformOK  *bool           `json:"platformOk"`
	Declares    json.RawMessage `json:"declares"`
}

func (p modRow) name() string { return firstNonEmpty(p.Name, p.ID) }

func (p modRow) meta() string {
	var bits []string
	if p.Version != "" {
		bits = append(bits, "v"+p.Version)
	}
	if p.Linked {
		bits = append(bits, i18n.T("mods.linked"))
	}
	if p.PlatformOK != nil && !*p.PlatformOK {
		bits = append(bits, i18n.T("mods.unsupportedPlatform"))
	}
	return strings.Join(bits, " · ")
}

func (p modRow) about() string {
	if string(p.Declares) == "null" {
		return i18n.T("mods.manage.unreadable")
	}
	return p.Description
}

type builtinMod struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Installed   bool   `json:"installed"`
}

type marketEntry struct {
	Ref        string `json:"ref"`
	Desc       string `json:"desc"`
	Stars      *int   `json:"stars"`
	FirstParty bool   `json:"firstParty"`
	Installed  bool   `json:"installed"`
}

type pluginsReply struct {
	Plugins []modRow `json:"plugins"`
}

type builtinsReply struct {
	Mods []builtinMod `json:"mods"`
}

type marketReply struct {
	Offline bool          `json:"offline"`
	Entries []marketEntry `json:"entries"`
}

type modAsk struct {
	open *ui.Signal[bool]
	busy *ui.Signal[bool]
	err  *ui.Signal[string]
	turn int
}

func newModAsk() *modAsk {
	return &modAsk{open: ui.NewSignal(false), busy: ui.NewSignal(false), err: ui.NewSignal("")}
}

func (a *modAsk) show() {
	a.turn++
	a.err.Set("")
	a.open.Set(true)
}

type modsModel struct {
	app      *state.App
	ctx      *ui.Context
	plugins  *loader[pluginsReply]
	builtins *loader[builtinsReply]
	market   *loader[marketReply]
	chosen   *ui.Signal[string]
	featured *ui.Signal[string]
	folded   *ui.Signal[bool]
	spec     *ui.Signal[string]
	install  *modAsk
	wanted   *ui.Signal[string]
	remove   *modAsk
	removing *ui.Signal[string]
}

var modsModels perApp[modsModel]

func modsFor(app *state.App) *modsModel {
	return modsModels.of(app, func() *modsModel {
		return &modsModel{
			app:      app,
			plugins:  newLoader[pluginsReply](app, "plugins.list", nil),
			builtins: newLoader[builtinsReply](app, "builtinMods.list", nil),
			market:   newLoader[marketReply](app, "plugins.market", nil),
			chosen:   ui.NewSignal(""),
			featured: ui.NewSignal(""),
			folded:   ui.NewSignal(true),
			spec:     ui.NewSignal(""),
			install:  newModAsk(),
			wanted:   ui.NewSignal(""),
			remove:   newModAsk(),
			removing: ui.NewSignal(""),
		}
	})
}

func (m *modsModel) call(op string, args map[string]any, timeout time.Duration, done func(err error)) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), timeout)
		defer cancel()
		err := m.app.Client.Request(ctx, op, args, nil)
		m.app.Post(func() { done(err) })
	}()
}

func (m *modsModel) fail(err error) {
	if m.ctx != nil {
		m.ctx.AddToast(ui.Toast{Title: errorText(err), Type: "error"})
	}
}

func (m *modsModel) flip(op string, args map[string]any, reload, failed func()) {
	m.call(op, args, modCallTimeout, func(err error) {
		if err != nil {
			failed()
			m.fail(err)
		}
		reload()
	})
}

func (m *modsModel) setEnabled(id string, on bool, failed func()) {
	m.flip("plugin.setEnabled", map[string]any{"id": id, "enabled": on}, m.plugins.reload, failed)
}

func (m *modsModel) setBuiltin(id string, on bool, failed func()) {
	m.flip("builtinMod.setInstalled", map[string]any{"id": id, "installed": on}, m.builtins.reload, failed)
}

func (m *modsModel) run(ask *modAsk, op string, args map[string]any, timeout time.Duration, done func()) {
	if ask.busy.Peek() {
		return
	}
	turn := ask.turn
	ask.busy.Set(true)
	ask.err.Set("")
	m.call(op, args, timeout, func(err error) {
		ask.busy.Set(false)
		m.plugins.reload()
		m.market.reload()
		watching := ask.open.Peek() && ask.turn == turn
		switch {
		case err == nil:
			if watching {
				ask.open.Set(false)
			}
			done()
		case watching:
			ask.err.Set(errorText(err))
		default:
			m.fail(err)
		}
	})
}

func (m *modsModel) askInstall(spec string) {
	if spec = strings.TrimSpace(spec); spec == "" {
		return
	}
	m.wanted.Set(spec)
	m.install.show()
}

func (m *modsModel) runInstall() {
	spec := m.wanted.Peek()
	m.run(m.install, "plugin.install", map[string]any{"spec": spec}, modInstallTimeout, func() {
		if strings.TrimSpace(m.spec.Peek()) == spec {
			m.spec.Set("")
		}
	})
}

func (m *modsModel) askRemove(id string) {
	m.removing.Set(id)
	m.remove.show()
}

func (m *modsModel) runRemove() {
	m.run(m.remove, "plugin.remove", map[string]any{"id": m.removing.Peek()}, modCallTimeout, func() {})
}

func (m *modsModel) plugin(id string) modRow {
	for _, p := range m.plugins.data.Get().Plugins {
		if p.ID == id {
			return p
		}
	}
	return modRow{ID: id}
}

func (m *modsModel) builtin(id string) (builtinMod, bool) {
	for _, mod := range m.builtins.data.Get().Mods {
		if mod.ID == id {
			return mod, true
		}
	}
	return builtinMod{ID: id}, false
}

func (m *modsModel) entry(ref string) (marketEntry, bool) {
	for _, entry := range m.market.data.Get().Entries {
		if strings.EqualFold(entry.Ref, ref) {
			return entry, true
		}
	}
	return marketEntry{Ref: ref}, false
}

func (m *modsModel) hasFlow() bool {
	for _, p := range m.plugins.data.Get().Plugins {
		if p.ID == flowID {
			return true
		}
	}
	return false
}

func (m *modsModel) flowOn() bool {
	flow, _ := m.entry(flowRef)
	return flow.Installed || m.hasFlow()
}

func (m *modsModel) tab() string {
	if chosen := m.chosen.Get(); chosen != "" {
		return chosen
	}
	if m.plugins.loaded.Get() == 1 && len(m.plugins.data.Get().Plugins) == 0 {
		return "market"
	}
	return "installed"
}

func (m *modsModel) litTab() string {
	if m.chosen.Get() == "" && m.plugins.loaded.Get() == 0 {
		return ""
	}
	return m.tab()
}

func (m *modsModel) shownFeature() string {
	_, flow := m.entry(flowRef)
	kanban, hasKanban := m.builtin("kanban")
	known := map[string]bool{"flow": flow, "kanban": hasKanban}
	wanted := m.featured.Get()
	if wanted == "" {
		wanted = "flow"
		if m.flowOn() && hasKanban && !kanban.Installed {
			wanted = "kanban"
		}
	}
	if known[wanted] {
		return wanted
	}
	if m.market.loaded.Get() != 0 {
		for _, id := range []string{"flow", "kanban"} {
			if known[id] {
				return id
			}
		}
	}
	return ""
}

func manifestURL(spec string) string {
	parts := strings.Split(spec, "/")
	if len(parts) < 2 {
		return ""
	}
	path := append([]string{parts[0], parts[1], "blob", "HEAD"}, parts[2:]...)
	for i, part := range path {
		if part == "" {
			return ""
		}
		path[i] = url.PathEscape(part)
	}
	return "https://github.com/" + strings.Join(path, "/") + "/rove-mod.toml"
}
