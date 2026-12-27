package bots

import (
	"encoding/json"
	"regexp"
	"strings"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type liveSnapshot struct {
	Seen       bool
	Working    bool
	Compacting bool
	Text       bool
	Tool       string
	Ask        bool
}

func (p *panelState) onLive(app *state.App, id string) func(json.RawMessage) {
	return func(raw json.RawMessage) {
		var ev bridge.LiveUpdate
		if json.Unmarshal(raw, &ev) != nil || ev.TaskID != id {
			return
		}
		app.Post(func() {
			if ev.TabID != p.engineTab(id) {
				return
			}
			snap := liveSnapshot{}
			if l := ev.Live; l != nil {
				snap = liveSnapshot{Seen: true, Working: l.Working, Compacting: l.Compacting, Text: l.Text != "", Tool: l.Tool, Ask: l.Ask != nil}
			}
			if p.live[id] == snap {
				return
			}
			p.live[id] = snap
			p.bump()
		})
	}
}

func (p *panelState) turnKind(id string) string {
	p.m.Payload.Get()
	t, ok := p.botTask(id)
	if !ok {
		return ""
	}
	if st, ok := t.TabStatus[p.engineTab(id)]; ok {
		return st.Kind
	}
	if t.RowStatus != nil {
		return t.RowStatus.Kind
	}
	return ""
}

func (p *panelState) working(id string) bool {
	if l := p.live[id]; l.Seen {
		return (l.Working || l.Compacting) && !l.Ask
	}
	return p.turnKind(id) == "running"
}

func (p *panelState) step(id string) string {
	l := p.live[id]
	switch {
	case l.Compacting:
		return i18n.T("botpanel.compacting")
	case l.Tool != "":
		return l.Tool
	case l.Text:
		return i18n.T("botpanel.writing")
	}
	return i18n.T("botpanel.reading")
}

func pnIcon(e *pnEngine) icons.EngineIcon { return icons.ParseEngineIcon(e.Icon) }

var pnClaudeFull = regexp.MustCompile(`(?i)^claude-(fable|opus|sonnet|haiku)-(\d+)(?:-(\d+))?(?:-\d{8})?(\[[^\]]+\])?$`)
var pnClaudeAlias = regexp.MustCompile(`(?i)^(fable|opus|sonnet|haiku)(\[[^\]]+\])?$`)

func pnModelLabel(engine, model string, models []pnModelInfo) string {
	raw := strings.TrimSpace(model)
	if raw == "" {
		return ""
	}
	for _, m := range models {
		if m.ID == raw && m.Label != "" {
			return m.Label
		}
	}
	title := func(w string) string { return strings.ToUpper(w[:1]) + strings.ToLower(w[1:]) }
	if g := pnClaudeFull.FindStringSubmatch(raw); g != nil {
		version := g[2]
		if g[3] != "" {
			version += "." + g[3]
		}
		out := title(g[1]) + " " + version
		if g[4] != "" {
			out += " " + g[4]
		}
		return out
	}
	if g := pnClaudeAlias.FindStringSubmatch(raw); g != nil && (engine == "" || engine == "claude") {
		out := title(g[1])
		if g[2] != "" {
			out += " " + g[2]
		}
		return out
	}
	return raw
}

func (p *panelState) engine(id string) *pnEngine {
	for i := range p.engines.val.Engines {
		if p.engines.val.Engines[i].ID == id {
			return &p.engines.val.Engines[i]
		}
	}
	return nil
}

func (p *panelState) runtime(id string) (engineID, engineName, model, label string) {
	b := p.bot(id)
	t, _ := p.botTask(id)
	mainTab := p.engineTab(id) == "tab-1"
	observed := b.model.val
	if mainTab && t.Engine != nil {
		engineID, engineName, model = t.Engine.IDValue(), t.Engine.Name, t.Model
	}
	if engineID == "" {
		engineID = observed.Engine
	}
	row := p.engine(engineID)
	if row != nil {
		engineName = row.Name
	}
	if engineName == "" {
		engineName = engineID
	}
	if engineName == "" {
		engineName = p.engineTabName(id)
	}
	if model == "" && (observed.Engine == "" || observed.Engine == engineID) {
		model = observed.Model
	}
	models := observed.Models
	if len(models) == 0 && row != nil {
		models = row.Models
	}
	label = pnModelLabel(engineID, model, models)
	return
}

func (p *panelState) runtimeSummary(id string) (string, *pnEngine) {
	engineID, name, _, label := p.runtime(id)
	row := p.engine(engineID)
	if name == "" {
		return label, row
	}
	if label == "" {
		label = i18n.T("botpanel.default")
	}
	return name + " · " + label, row
}
