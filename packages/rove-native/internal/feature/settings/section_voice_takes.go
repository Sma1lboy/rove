package settings

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

type takeStage struct {
	Stage string `json:"stage"`
	Text  string `json:"text"`
}

type takePartial struct {
	Audio float64 `json:"audio"`
	Text  string  `json:"text"`
	Ms    float64 `json:"ms"`
	Error string  `json:"error"`
}

type takeTerm struct {
	Term   string `json:"term"`
	Prompt bool   `json:"prompt"`
}

type takePolish struct {
	Model        string  `json:"model"`
	PromptChars  float64 `json:"promptChars"`
	ContextChars float64 `json:"contextChars"`
	Ms           float64 `json:"ms"`
	Error        string  `json:"error"`
}

type takeRecord struct {
	At             float64       `json:"at"`
	Seconds        float64       `json:"seconds"`
	Text           string        `json:"text"`
	Ms             *float64      `json:"ms"`
	Reason         string        `json:"reason"`
	Error          string        `json:"error"`
	Backend        string        `json:"backend"`
	Language       string        `json:"language"`
	Terms          *[]takeTerm   `json:"terms"`
	Stages         []takeStage   `json:"stages"`
	RecognizerMs   *float64      `json:"recognizerMs"`
	Chunks         *float64      `json:"chunks"`
	PartialBackend string        `json:"partialBackend"`
	Partials       []takePartial `json:"partials"`
	Polish         *takePolish   `json:"polish"`
}

type takesState struct {
	app    *state.App
	takes  *ui.Signal[[]takeRecord]
	loaded *ui.Signal[bool]
	busy   *ui.Signal[bool]
	err    *ui.Signal[string]
}

type takeColor func(theme.Palette) s.Color

func takeInk(p theme.Palette) s.Color    { return p.Ink }
func takeMuted(p theme.Palette) s.Color  { return p.Muted }
func takeSubtle(p theme.Palette) s.Color { return p.Subtle }
func takeAccent(p theme.Palette) s.Color { return p.Accent }
func takeError(p theme.Palette) s.Color  { return p.Error }

func (c takeColor) attr(app *state.App) s.Attr {
	return s.TextColor(func() s.Color { return c(app.Palette.Get()) })
}

func takesFor(m *model) *takesState {
	return m.stateOf("voice.takes", func() any {
		return &takesState{
			app:    m.app,
			takes:  ui.NewSignalFunc[[]takeRecord](nil, nil),
			loaded: ui.NewSignal(false),
			busy:   ui.NewSignal(false),
			err:    ui.NewSignal(""),
		}
	}).(*takesState)
}

func (ts *takesState) load() {
	if ts.busy.Peek() {
		return
	}
	ts.busy.Set(true)
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Takes []takeRecord `json:"takes"`
		}
		err := ts.app.Client.Request(ctx, "voice.takes", map[string]any{}, &reply)
		ts.app.Post(func() {
			ts.busy.Set(false)
			ts.err.Set(errorText(err))
			if err == nil {
				ts.takes.Set(reply.Takes)
				ts.loaded.Set(true)
			}
		})
	}()
}

func voiceTakesGroup(app *state.App, m *model) ui.Element {
	ts := takesFor(m)
	return settingGroupFoot(app, "settings.voice.takes.title", tr("settings.voice.takes.hint"), func() {
		ui.Row().Style(
			s.Width(s.Fill), s.Padding(12, 14), s.Gap(12), s.Align(s.Center), s.Justify(s.SpaceBetween),
		).Key("setting:dev.takes").Children(func() {
			takeMeta(app, func() string {
				switch {
				case ts.err.Get() != "":
					return ts.err.Get()
				case ts.loaded.Get():
					return takeCount("settings.voice.takes.count", len(ts.takes.Get()))
				}
				return i18n.T("settings.voice.takes.notLoaded")
			}, takeMuted).Style(s.Grow(1), s.MinWidth(0), s.Wrap(true))
			settingButton(app, "voice-takes-load", func() string {
				if ts.loaded.Get() {
					return i18n.T("settings.voice.takes.refresh")
				}
				return i18n.T("settings.voice.takes.load")
			}, false, func() bool { return ts.busy.Get() }, ts.load)
		})
		notice := func(show func() bool, key string) {
			ui.Show(show, func() {
				rowDivider(app)
				ui.Row().Style(s.Width(s.Fill), s.Padding(12, 14)).Children(func() {
					voiceText(app, tr(key), takeMuted)
				})
			})
		}
		notice(func() bool { return ts.busy.Get() && !ts.loaded.Get() }, "settings.voice.takes.loading")
		notice(func() bool { return ts.loaded.Get() && len(ts.takes.Get()) == 0 }, "settings.voice.takes.empty")
		ui.Column().Style(s.Width(s.Fill)).Children(func() {
			ui.For(ts.takes, func(t takeRecord) string {
				return strconv.FormatFloat(t.At, 'f', -1, 64) + "-" + strconv.FormatFloat(t.Seconds, 'f', -1, 64)
			}, func(t takeRecord) {
				rowDivider(app)
				voiceTakeRow(app, t)
			})
		})
	})
}

func takeCount(key string, n int) string {
	if n == 1 {
		key += "One"
	}
	return tf(key, "count", strconv.Itoa(n))
}

func takeNumber(v float64) string {
	return strconv.FormatFloat(v, 'f', -1, 64)
}

func takeMeta(app *state.App, text func() string, color takeColor) ui.Element {
	return ui.Text(text).Style(s.FontSize(typeScale(app).Meta), s.LineHeight(theme.BodyLineHeight), color.attr(app))
}

func (t takeRecord) summary() string {
	switch {
	case t.Reason != "":
		return i18n.T("settings.voice.takes.reason." + t.Reason)
	case t.Error != "":
		return tf("settings.voice.takes.failed", "error", t.Error)
	case t.Text != "":
		return t.Text
	}
	return i18n.T("settings.voice.takes.noText")
}

func (t takeRecord) facts() string {
	var out []string
	if t.Backend != "" {
		out = append(out, t.Backend)
	}
	if t.RecognizerMs != nil {
		out = append(out, takeNumber(*t.RecognizerMs)+" ms")
	}
	if t.Language != "" {
		out = append(out, t.Language)
	}
	if t.Terms != nil {
		out = append(out, takeCount("settings.voice.takes.terms", len(*t.Terms)))
	}
	return strings.Join(out, " · ")
}

func voiceTakeRow(app *state.App, t takeRecord) {
	sz := typeScale(app)
	open := ui.NewSignal(false)
	co := ui.CollapsibleBase(open)
	co.Trigger.Label(t.summary).Style(
		s.Width(s.Fill), s.Padding(8, 14), s.Gap(12), s.Align(s.Center), s.Cursor(s.CursorPointer),
	).Children(func() {
		clock := time.UnixMilli(int64(t.At)).In(time.Local).Format("15:04:05")
		takeMeta(app, func() string { return clock }, takeSubtle).Style(s.Shrink(0))
		takeMeta(app, func() string { return strconv.FormatFloat(t.Seconds, 'f', 1, 64) + "s" }, takeMuted).Style(s.Shrink(0))
		color := takeColor(takeInk)
		if t.Reason != "" || t.Error != "" {
			color = takeMuted
		}
		ui.Text(t.summary).Style(s.FontSize(sz.Body), s.Grow(1), s.MinWidth(0), s.SingleLine(true), color.attr(app))
		if t.Ms != nil {
			takeMeta(app, func() string { return takeNumber(*t.Ms) + " ms" }, takeMuted).Style(s.Shrink(0))
		}
	})
	if len(t.Stages) == 0 {
		return
	}
	co.Panel(func(panel ui.Element) {
		panel.Style(s.Width(s.Fill), s.Padding(0, 14, 10, 18), s.Gap(8))
		takeMeta(app, t.facts, takeSubtle)
		if t.Terms != nil && len(*t.Terms) > 0 {
			takeTerms(app, *t.Terms)
		}
		if t.Chunks != nil {
			takePartials(app, t)
		}
		for i, stage := range t.Stages {
			takeStageRow(app, t.Stages, i, stage)
		}
		if t.Polish != nil {
			takePolishLine(app, *t.Polish)
		}
	})
}

func takeTerms(app *state.App, terms []takeTerm) {
	sz := typeScale(app)
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(8)).Children(func() {
		for _, term := range terms {
			color := takeColor(takeSubtle)
			if term.Prompt {
				color = takeInk
			}
			ui.Text(term.Term).Style(s.Font(theme.MonoFont), s.FontSize(sz.Mono), color.attr(app))
		}
		takeMeta(app, func() string { return "— " + i18n.T("settings.voice.takes.promptLegend") }, takeSubtle)
	})
}

func takeRevision(app *state.App, before, after string) {
	from, to := []rune(before), []rune(after)
	kept := 0
	for kept < len(from) && kept < len(to) && from[kept] == to[kept] {
		kept++
	}
	ui.RichText(func() {
		ui.Text(string(to[:kept])).Style(takeColor(takeMuted).attr(app))
		if dropped := string(from[kept:]); dropped != "" {
			ui.Text(dropped).Style(s.Strikethrough(true), takeColor(takeError).attr(app))
		}
		ui.Text(string(to[kept:])).Style(takeColor(takeInk).attr(app))
	}).Selectable().Style(s.Grow(1), s.MinWidth(0), s.FontSize(typeScale(app).Body), s.LineHeight(theme.BodyLineHeight))
}

func takePartials(app *state.App, t takeRecord) {
	shown := slices.DeleteFunc(slices.Clone(t.Partials), func(p takePartial) bool { return p.Text == "" && p.Error == "" })
	line := func(label func() string, color takeColor, body func()) {
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Start)).Children(func() {
			takeMeta(app, label, color).Style(s.Width(112), s.Shrink(0), s.SingleLine(true))
			body()
		})
	}
	takeMeta(app, func() string {
		by := t.PartialBackend
		if by == "" {
			by = i18n.T("settings.voice.takes.noPartials")
		}
		return tf("settings.voice.takes.live", "chunks", takeNumber(*t.Chunks), "partials", strconv.Itoa(len(shown)), "by", by)
	}, takeSubtle).Style(s.Wrap(true))
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(4), s.PaddingLeft(8), s.BorderWidth(0, 0, 0, 2),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		before := ""
		for _, partial := range shown {
			prev := before
			before = partial.Text
			label := strconv.FormatFloat(partial.Audio, 'f', 1, 64) + "s · " + takeNumber(partial.Ms) + " ms"
			line(func() string { return label }, takeSubtle, func() {
				if partial.Error != "" {
					takeMeta(app, func() string { return partial.Error }, takeError).Style(s.Grow(1), s.MinWidth(0), s.Wrap(true))
					return
				}
				takeRevision(app, prev, partial.Text)
			})
		}
		line(tr("settings.voice.takes.final"), takeAccent, func() { takeRevision(app, before, t.Stages[0].Text) })
	})
	takeMeta(app, tr("settings.voice.takes.liveLegend"), takeSubtle).Style(s.Wrap(true))
}

func takeStageRow(app *state.App, stages []takeStage, i int, stage takeStage) {
	changed := i > 0 && stage.Text != stages[i-1].Text
	name := func() string {
		key := "settings.voice.takes.stage." + stage.Stage
		if text := i18n.T(key); text != key {
			return text
		}
		return stage.Stage
	}
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(2), s.PaddingLeft(8), s.BorderWidth(0, 0, 0, 2),
		s.BorderColor(func() s.Color {
			if changed {
				return app.Palette.Get().Accent
			}
			return app.Palette.Get().Line
		}),
	).Children(func() {
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			takeMeta(app, name, takeMuted)
			if changed {
				takeMeta(app, tr("settings.voice.takes.changed"), takeAccent)
			} else if i > 0 {
				takeMeta(app, tr("settings.voice.takes.same"), takeSubtle)
			}
		})
		if changed || i == 0 {
			text := stage.Text
			if text == "" {
				text = "—"
			}
			voiceText(app, func() string { return text }, takeInk).Selectable()
		}
	})
}

func takePolishLine(app *state.App, p takePolish) {
	ui.RichText(func() {
		ui.Text(func() string {
			model := p.Model
			if model == "" {
				model = "?"
			}
			return tf("settings.voice.takes.polish", "model", model, "ms", takeNumber(p.Ms),
				"prompt", takeNumber(p.PromptChars), "context", takeNumber(p.ContextChars))
		}).Style(takeColor(takeSubtle).attr(app))
		if p.Error != "" {
			ui.Text(" · " + p.Error).Style(takeColor(takeError).attr(app))
		}
	}).Style(s.FontSize(typeScale(app).Meta), s.LineHeight(theme.BodyLineHeight))
}
