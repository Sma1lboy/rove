package composer

import (
	"context"
	"errors"
	"maps"
	"slices"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const searchFromModels = 8

type engineChoiceState struct {
	View   string
	Engine string
	Model  string
	Effort string
	Asking bool
	Error  string
}

type pickRow struct {
	Key      string
	Label    string
	Selected bool
	Run      func()
}

// botSession is true where the engine is changed through bots.*, not tab.setEngine.
func (sc *composerState) botSession() bool {
	t, ok := taskByID(sc.app, sc.taskID)
	return ok && (t.Connector == "bot" || t.Connector == "bot-chat")
}

func (sc *composerState) pinned() (model, effort string) {
	raw := sc.modelRaw[sc.key()]
	if raw.Pinned != nil {
		model = *raw.Pinned
	}
	if raw.Effort != nil {
		effort = *raw.Effort
	}
	if sc.botSession() {
		model = sc.modelSig.Peek().Model
	}
	return model, effort
}

func (sc *composerState) resetChoice() {
	model, effort := sc.pinned()
	sc.choice.Set(engineChoiceState{Engine: sc.modelSig.Peek().Engine, Model: model, Effort: effort})
	sc.modelSearch.Set("")
	sc.engineCursor.Set(0)
}

func (sc *composerState) closeChoice() {
	sc.engineOpen.Set(false)
	sc.choice.Set(engineChoiceState{})
}

func (sc *composerState) editChoice(edit func(*engineChoiceState)) {
	c := sc.choice.Peek()
	edit(&c)
	sc.choice.Set(c)
}

func (sc *composerState) show(view string) {
	sc.editChoice(func(c *engineChoiceState) { c.View = view })
	sc.modelSearch.Set("")
	sc.engineCursor.Set(0)
}

func (sc *composerState) pickedEngine(c engineChoiceState) (name string, models []modelOption, efforts []string) {
	info := sc.modelSig.Peek()
	if c.Engine == info.Engine {
		return info.Name, info.Models, info.EffortLevels
	}
	if e := sc.engineFor(c.Engine); e != nil {
		return e.Name, e.Models, e.EffortLevels
	}
	return c.Engine, nil, nil
}

func orDefault(v string) string {
	if v == "" {
		return i18n.T("composer.default")
	}
	return v
}

func (sc *composerState) pickRows(c engineChoiceState) []pickRow {
	name, models, efforts := sc.pickedEngine(c)
	info := sc.modelSig.Peek()
	spec := choiceSpec{
		choice: c, name: name, models: models, efforts: efforts,
		model: info.AcceptsModel || c.Engine != info.Engine, engine: len(sc.engines) > 0,
		search: sc.modelSearch.Get, edit: sc.editChoice, show: sc.show,
	}
	if c.View == "engine" {
		for _, e := range sc.engines {
			id := e.ID
			if e.Ready != nil && !*e.Ready && id != info.Engine {
				continue
			}
			if bot := sc.botSession(); id != info.Engine && (!bot && sc.tab() != firstTab || bot && !slices.Contains(sc.botEngines, id)) {
				continue
			}
			spec.engines = append(spec.engines, pickRow{Key: "composer-engine-option:" + id, Label: e.Name, Selected: id == c.Engine, Run: func() {
				sc.editChoice(func(c *engineChoiceState) {
					if c.Engine != id {
						c.Engine, c.Model, c.Effort = id, "", ""
						if id == info.Engine {
							c.Model, c.Effort = sc.pinned()
						}
					}
					c.Asking, c.Error = false, ""
				})
				sc.show("")
			}})
		}
	}
	return choiceRows(spec)
}

// choiceSpec is what the engine, model and effort menu lists; engines are the
// caller's own rows for the engine view.
type choiceSpec struct {
	choice        engineChoiceState
	name          string
	models        []modelOption
	efforts       []string
	engine, model bool
	engines       []pickRow
	search        func() string
	edit          func(func(*engineChoiceState))
	show          func(view string)
}

func choiceRows(v choiceSpec) []pickRow {
	c := v.choice
	var rows []pickRow
	switch c.View {
	case "engine":
		return v.engines
	case "model":
		query := strings.TrimSpace(v.search())
		exact := false
		set := func(id string) func() {
			return func() {
				v.edit(func(c *engineChoiceState) { c.Model, c.Asking, c.Error = id, false, "" })
				v.show("")
			}
		}
		for _, m := range modelOptions(sessionModelInfo{Engine: c.Engine, Model: c.Model, Models: v.models}) {
			exact = exact || m.ID == query
			if query == "" || fuzzyMatch(query, m.Label+" "+m.ID) {
				rows = append(rows, pickRow{Key: "composer-model-option:" + m.ID, Label: m.Label, Selected: m.ID == c.Model, Run: set(m.ID)})
			}
		}
		if query != "" && !exact {
			label := strings.ReplaceAll(i18n.T("composer.useModel"), "{model}", query)
			rows = append(rows, pickRow{Key: "composer-model-typed", Label: label, Run: set(query)})
		}
	case "effort":
		for _, level := range effortOptions(sessionModelInfo{EffortLevels: v.efforts}) {
			rows = append(rows, pickRow{Key: "composer-effort-option:" + level, Label: orDefault(level), Selected: level == c.Effort, Run: func() {
				v.edit(func(c *engineChoiceState) { c.Effort, c.Asking, c.Error = level, false, "" })
				v.show("")
			}})
		}
	default:
		open := func(view, key, value string) {
			rows = append(rows, pickRow{Key: "composer-pick-" + view, Label: i18n.T(key) + " · " + value + "  ›", Run: func() { v.show(view) }})
		}
		if v.engine {
			open("engine", "composer.engine", v.name)
		}
		if v.model {
			open("model", "composer.model", orDefault(formatModelLabel(c.Engine, c.Model, v.models)))
		}
		if len(v.efforts) > 0 {
			open("effort", "composer.effort", orDefault(c.Effort))
		}
	}
	return rows
}

func (sc *composerState) changed(c engineChoiceState) bool {
	model, effort := sc.pinned()
	return c.Engine != sc.modelSig.Peek().Engine || c.Model != model || c.Effort != effort
}

func (sc *composerState) working() bool {
	t, ok := taskByID(sc.app, sc.taskID)
	return turnRunning(sc.app) || ok && t.RowStatus != nil && t.RowStatus.Kind == "needs-input"
}

var engineFailures = map[string]string{
	"ENGINE_DRAFT":     "composer.failDraft",
	"COMMANDS_RUNNING": "composer.failCommands",
	"CANNOT_RESUME":    "composer.failResume",
	"RESTART_FAILED":   "composer.failRestart",
	"TASK_BUSY":        "composer.failBusy",
}

// engineRunning is false only when the session's tab says its engine is not.
func (sc *composerState) engineRunning() bool {
	for _, t := range sc.app.Tabs.Peek()[sc.taskID] {
		if t.ID == sc.tab() {
			return (t.Alive == nil || *t.Alive) && (t.EngineAlive == nil || *t.EngineAlive)
		}
	}
	return true
}

// apply sends the choice: when is "after-turn", "now", or "next-start" for another engine.
func (sc *composerState) apply(when string) {
	c := sc.choice.Peek()
	taskID, key := sc.taskID, sc.key()
	if taskID == "" || sc.modelBusy.Peek() {
		return
	}
	_, models, _ := sc.pickedEngine(c)
	pick := engineSummary(sc.app, taskID, sessionModelInfo{Engine: c.Engine, Name: sc.engineName(c.Engine), Model: c.Model, Effort: c.Effort, Models: models})
	op, args := "tab.setEngine", map[string]any{"taskId": taskID, "tabId": sc.tab(), "when": when}
	model, effort := sc.pinned()
	if c.Model != model {
		args["model"] = c.Model
	}
	if c.Effort != effort {
		args["effort"] = c.Effort
	}
	if when == "next-start" {
		op, args = "task.setEngine", map[string]any{"taskId": taskID, "engine": c.Engine, "model": c.Model, "effort": c.Effort}
	}
	bot, other := sc.botSession(), c.Engine != sc.modelSig.Peek().Engine
	at := map[string]any{"taskId": taskID, "tabId": sc.tab()}
	newModel, newEffort := c.Model != model, c.Effort != effort
	sc.modelBusy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply struct {
			Applied string `json:"applied"`
		}
		var err error
		if bot {
			err = sc.applyBot(ctx, at, c, other, newModel, newEffort, &reply.Applied)
		} else {
			err = sc.do(ctx, op, args, &reply)
		}
		sc.dispatch(func() {
			sc.modelBusy.Set(false)
			if err != nil {
				msg := kit.ErrorText(err)
				var api *bridge.APIError
				if errors.As(err, &api) && engineFailures[api.Code] != "" {
					msg = i18n.T(engineFailures[api.Code])
				}
				if sc.key() == key && sc.engineOpen.Peek() {
					sc.editChoice(func(c *engineChoiceState) { c.Error, c.Asking = msg, false })
				} else {
					sc.toastError(msg)
				}
				if bot {
					sc.fetchModel(taskID)
				}
				return
			}
			done := "composer.engineNow"
			switch {
			case when == "next-start" || reply.Applied == "next-start":
				done = "composer.engineNext"
			case reply.Applied == "after-turn":
				done = "composer.engineQueued"
			}
			sc.toast(strings.ReplaceAll(i18n.T(done), "{pick}", pick))
			if sc.key() == key {
				sc.closeChoice()
				sc.fetchModel(taskID)
				sc.fetchQueue(taskID)
			}
		})
	}()
}

// applyBot switches a bot the way the web menu does: no restart timing to choose.
func (sc *composerState) applyBot(ctx context.Context, at map[string]any, c engineChoiceState, other, newModel, newEffort bool, applied *string) error {
	args := maps.Clone(at)
	if other {
		args["engine"] = c.Engine
		if c.Model != "" {
			args["model"] = c.Model
		}
		if c.Effort != "" {
			args["effort"] = c.Effort
		}
		return sc.do(ctx, "bots.setEngine", args, nil)
	}
	if newModel {
		args["model"] = c.Model
		if err := sc.do(ctx, "bots.setModel", args, nil); err != nil {
			return err
		}
	}
	if !newEffort {
		return nil
	}
	args = maps.Clone(at)
	if c.Effort != "" {
		args["effort"] = c.Effort
	}
	var reply struct {
		Applied string `json:"applied"`
	}
	err := sc.do(ctx, "bots.setEffort", args, &reply)
	*applied = reply.Applied
	return err
}

func (sc *composerState) engineName(id string) string {
	if e := sc.engineFor(id); e != nil {
		return e.Name
	}
	return id
}

func engineChip(app *state.App, h feature.ComposerHandle) {
	sc := stateOf(app)
	sc.bind(h)
	ui.Show(func() bool {
		info := sc.modelSig.Get()
		return info.Loaded && (info.Engine != "" || info.Model != "")
	}, func() {
		info := func() sessionModelInfo { return sc.modelSig.Get() }
		title := func() string {
			return i18n.T("composer.engineTitle") + ": " + engineSummary(app, h.TaskID(), info())
		}
		btn := ui.Button("").Key("composer-engine").
			Label(title).
			Tooltip(title).
			KeepFocus().
			OnClick(func() {
				if sc.engineOpen.Peek() {
					sc.closeChoice()
					return
				}
				sc.closeMenus()
				sc.resetChoice()
				sc.engineOpen.Set(true)
			}).
			Style(iconToolStyle(app)).Children(func() {
			engineChipFace(app, info)
		})
		ui.PopoverBase(btn, sc.engineOpen, func(panel ui.Element) {
			engineMenu(app, sc, panel)
		}, ui.Placement{Side: ui.SideTop, Align: s.End, Offset: 6})
	}, func() {})
}

func engineMenu(app *state.App, sc *composerState, panel ui.Element) {
	popoverPanel(app, panel)
	ui.Text(func() string { return i18n.T("composer.engineTitle") }).Style(popoverHeadingStyle(app))
	ui.DynamicOn(func() string { return sc.choice.Get().View }, func(view string) {
		if view != "" {
			kit.Link(app, "composer-pick-back", func() string { return i18n.T("composer.back") }, func() { sc.show("") }, kit.Ink).KeepFocus()
		}
		if _, models, _ := sc.pickedEngine(sc.choice.Peek()); view == "model" && (len(models) > searchFromModels || len(models) == 0) {
			ui.TextInput(sc.modelSearch).Key("composer-model-search").
				Placeholder(func() string { return i18n.T("composer.searchModel") }).
				Style(s.Width(s.Fill), s.Height(30), s.Radius(8)).
				Focus()
		}
	})
	ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(320)).Children(func() {
		ui.DynamicOn(func() string {
			c := sc.choice.Get()
			return c.View + "\x00" + c.Engine + "\x00" + c.Model + "\x00" + c.Effort + "\x00" + sc.modelSearch.Get()
		}, func(string) {
			ui.Column().Style(s.Width(s.Fill), s.Gap(2)).Children(func() {
				for i, row := range sc.pickRows(sc.choice.Peek()) {
					menuRow(app,
						func() bool { return row.Selected },
						func() bool { return sc.engineCursor.Get() == i },
						row.Label, row.Key, row.Run,
						func() { sc.engineCursor.Set(i) },
					)
				}
			})
		})
	})
	engineFoot(app, sc)
}

func engineFoot(app *state.App, sc *composerState) {
	ui.DynamicOn(func() engineChoiceState { return sc.choice.Get() }, func(c engineChoiceState) {
		if c.View != "" || !sc.changed(c) {
			return
		}
		other := c.Engine != sc.modelSig.Peek().Engine
		alive := sc.engineRunning()
		working := sc.working() && alive
		bot := sc.botSession()
		model, _ := sc.pinned()
		name := sc.engineName(c.Engine)
		note := i18n.T("composer.restartNote")
		switch {
		case bot && other && sc.working():
			note = i18n.T("composer.botBusy")
		case bot && other:
			note = strings.NewReplacer("{engine}", name, "{from}", sc.modelSig.Peek().Name).Replace(i18n.T("composer.botSwitchNote"))
		case bot:
			note = ""
		case other:
			note = strings.ReplaceAll(i18n.T("composer.elsewhereNote"), "{engine}", name)
		case !alive:
			note = i18n.T("composer.startNote")
		case c.Asking:
			note = i18n.T("composer.nowAsk")
		case working:
			note = i18n.T("composer.stillAnswering") + " " + note
		}
		if note != "" {
			ui.Text(note).Style(
				s.Padding(8, 12, 0, 12), s.FontSize(kit.Type(app).Meta), s.LineHeight(1.4),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		if c.Error != "" {
			ui.Text(c.Error).Style(
				s.Padding(4, 12, 0, 12), s.FontSize(kit.Type(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}
		button := func(key, label string, accent bool, run func()) {
			kit.Button(app, kit.ButtonProps{
				Key: key, Tone: kit.PrimaryIf(accent), OnClick: run,
				Disabled: func() bool {
					// A bot switches engine only while idle, and cannot go back to the default model.
					return sc.modelBusy.Get() || bot && (other && sc.working() || !other && c.Model == "" && model != "")
				},
				Label: func() string {
					if sc.modelBusy.Get() {
						return i18n.T("composer.restarting")
					}
					return label
				},
			}).KeepFocus()
		}
		ui.Row().Style(s.Width(s.Fill), s.Padding(8), s.Gap(8), s.Justify(s.End), s.Wrap(true)).Children(func() {
			switch {
			case bot:
				label := i18n.T("composer.apply")
				if other {
					label = strings.ReplaceAll(i18n.T("composer.botSwitch"), "{engine}", name)
				}
				button("composer-engine-bot", label, true, func() { sc.apply("after-turn") })
			case other:
				// Only the first tab's engine follows the session's own setting.
				if sc.tab() == "tab-1" {
					button("composer-engine-next", strings.ReplaceAll(i18n.T("composer.nextStart"), "{engine}", name), false, func() { sc.apply("next-start") })
				}
				button("composer-engine-elsewhere", strings.ReplaceAll(i18n.T("composer.elsewhere"), "{engine}", name), true, func() {
					task, tab := sc.taskID, sc.tab()
					sc.closeChoice()
					sc.app.OpenHandoffWith(task, tab, c.Engine, c.Model, c.Effort)
				})
			case c.Asking && working:
				button("composer-engine-cancel", i18n.T("composer.cancel"), false, func() {
					sc.editChoice(func(c *engineChoiceState) { c.Asking = false })
				})
				button("composer-engine-now-confirm", i18n.T("composer.nowConfirm"), true, func() { sc.apply("now") })
			case working:
				button("composer-engine-now", i18n.T("composer.now"), false, func() {
					sc.editChoice(func(c *engineChoiceState) { c.Asking = true })
				})
				button("composer-engine-after", i18n.T("composer.afterTurn"), true, func() { sc.apply("after-turn") })
			default:
				label := "composer.apply"
				if !alive {
					label = "composer.startApply"
				}
				button("composer-engine-apply", i18n.T(label), true, func() { sc.apply("after-turn") })
			}
		})
	})
}

func menuHook(app *state.App, h feature.ComposerHandle, k feature.ComposerKey) bool {
	if k.Key == 0 || h.Composing != nil && h.Composing() {
		return false
	}
	sc := stateOf(app)
	sc.handle = h
	switch {
	case sc.modeOpen.Peek():
		options := sc.modeOptions()
		return listKeys(k, sc.modeCursor, len(options), func() { sc.modeOpen.Set(false) }, func(at int) {
			sc.modeOpen.Set(false)
			sc.pickMode(h, options[at])
		})
	case sc.contextOpen.Peek():
		if k.Key == ui.KeyEscape {
			sc.contextOpen.Set(false)
			return true
		}
	case sc.engineOpen.Peek():
		rows := sc.pickRows(sc.choice.Peek())
		return listKeys(k, sc.engineCursor, len(rows), sc.closeChoice, func(at int) { rows[at].Run() })
	}
	return false
}

func listKeys(k feature.ComposerKey, cursor *ui.Signal[int], n int, close func(), pick func(int)) bool {
	switch k.Key {
	case ui.KeyEscape:
		close()
		return true
	case ui.KeyDown, ui.KeyUp:
		if n == 0 {
			return false
		}
		step := 1
		if k.Key == ui.KeyUp {
			step = -1
		}
		cursor.Set((clampIndex(cursor.Peek(), n) + step + n) % n)
		return true
	case ui.KeyEnter, ui.KeyTab:
		if k.Mods != 0 || n == 0 {
			return false
		}
		pick(clampIndex(cursor.Peek(), n))
		return true
	}
	return false
}
