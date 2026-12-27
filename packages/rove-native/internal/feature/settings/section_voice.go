package settings

import (
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

const (
	voicePollEvery     = 2 * time.Second
	voiceSegmentChars  = 36
	voiceSegmentChoice = 4
)

func init() {
	registerSection(sectionDef{
		id:     "voice",
		icon:   "microphone",
		view:   voiceView,
		search: voiceSearch,
	})
}

func voiceSearch() []searchRow {
	rows := []searchRow{
		{id: "voice.dictation", labelKey: "settings.voice.dictation", hintKey: "settings.desc.voice", keywords: "voice dictation speech microphone whisper transcribe asr 语音 口述 麦克风"},
	}
	return append(rows, voiceDeviceSearch()...)
}

func voiceView(app *state.App, m *model) {
	st := voiceFor(m)
	st.load.ensure()
	if st.load.loaded.Peek() == 1 {
		st.load.reload()
	}
	voicePoll(st)
	ui.Watch(func() voiceCloud { return st.setup().endpoint() }, func(v, _ voiceCloud) { st.follow(v) })
	ui.Show(func() bool { return st.load.loaded.Get() == 1 }, func() {
		ui.Show(func() bool { return st.load.data.Get().Setup != nil }, func() {
			voiceBody(app, st)
		}, func() {
			voiceText(app, func() string {
				if model := st.load.data.Get().Model; model != nil {
					return *model
				}
				return i18n.T("settings.voice.unavailable")
			}, func(p theme.Palette) s.Color { return p.Muted })
		})
	}, func() {
		loaderStatus(app, st.load, "voice", "settings.loadFailed", st.load.reset)
	})
}

func voicePoll(st *voiceState) {
	ctx := ui.Current()
	ui.Watch(st.moving, func(on, _ bool) {
		if !on {
			return
		}
		var cancel func()
		var tick func()
		tick = func() {
			st.load.reload()
			cancel = ctx.After(voicePollEvery, tick)
		}
		cancel = ctx.After(voicePollEvery, tick)
		ui.OnCleanup(func() { cancel() })
	})
}

func voiceText(app *state.App, text func() string, color func(theme.Palette) s.Color) ui.Element {
	return ui.Text(text).Style(
		s.FontSize(kit.Type(app).Body), s.Wrap(true),
		s.TextColor(func() s.Color { return color(app.Palette.Get()) }),
	)
}

func voiceBody(app *state.App, st *voiceState) {
	uninstall := tr("settings.voice.uninstall")
	kit.Confirm(app, kit.ConfirmProps{Key: "voice-uninstall", Open: st.askLocal, Title: uninstall, Body: tr("settings.voice.uninstallAsk"), Action: uninstall, Danger: true, OnConfirm: func() { st.act("voice.uninstall", nil, 5*time.Minute, nil) }})
	forget := tr("settings.voice.forget")
	kit.Confirm(app, kit.ConfirmProps{Key: "voice-forget", Open: st.askCloud, Title: forget, Body: tr("settings.voice.forgetAsk"), Action: forget, Danger: true, OnConfirm: func() {
		st.act("voice.forgetCloud", nil, time.Minute, func() {
			st.baseURL.Set("")
			st.model.Set("")
		})
	}})

	settingGroup(app, "", func() {
		voiceChoice(app, "voice.dictation", tr("settings.voice.dictation"), st.stateHint, func() []string {
			if st.setup().localOk() || st.shown() == "local" {
				return []string{"off", "local", "cloud"}
			}
			return []string{"off", "cloud"}
		}, labelOfT("settings.voice.backend_"), st.shown, st.pick)
		voiceDeviceRows(app, func() bool { return st.load.data.Get().Available })
	})

	ui.Show(func() bool {
		sp := st.setup()
		return st.shown() == "local" || sp.LocalInstalled || sp.installing()
	}, func() {
		settingGroup(app, "settings.voice.backend_local", func() { voiceLocalRows(app, st) })
	})

	ui.Show(func() bool { return st.shown() == "cloud" || st.setup().Cloud != nil }, func() {
		settingGroupFoot(app, "settings.voice.cloudTitle", tr("settings.voice.cloudHint"), func() { voiceCloudForm(app, st) })
	})

	ui.Show(func() bool { return st.err.Get() != "" }, func() {
		voiceText(app, st.err.Get, func(p theme.Palette) s.Color { return p.Error })
	})
}

func voiceLocalRows(app *state.App, st *voiceState) {
	many := func() bool { return len(st.setup().LocalModels) > 1 }
	busy := func() bool { return st.busy.Get() }
	ui.Show(many, func() {
		voiceChoice(app, "voice.localModel", tr("settings.voice.model"), tr("settings.voice.localModelHint"), func() []string {
			var ids []string
			for _, m := range st.setup().LocalModels {
				ids = append(ids, m.ID)
			}
			return ids
		}, func(id string) string { return st.setup().titleOf(id) },
			func() string { return st.setup().local(st.picked.Get()).ID },
			func(id string) {
				if !st.setup().installing() {
					st.picked.Set(id)
				}
			})
	})
	withDivider(app, func() bool { return !many() }, func() {
		settingRow(app, "voice.local", func() string {
			return firstNonEmpty(st.setup().local(st.picked.Get()).Title, i18n.T("settings.voice.localTitle"))
		}, st.localHint, func() {
			ui.DynamicOn(func() string {
				sp := st.setup()
				switch {
				case sp.installing():
					return "installing"
				case sp.current(st.picked.Get()):
					return "installed"
				case sp.Blocked == nil:
					return "missing"
				}
				return ""
			}, func(kind string) {
				switch kind {
				case "installing":
					ui.Text(tr("settings.voice.installing")).Style(
						s.Font(theme.MonoFont), s.FontSize(kit.Type(app).Mono), s.SingleLine(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				case "installed":
					kit.Button(app, kit.ButtonProps{Key: "voice-uninstall", Label: tr("settings.voice.uninstall"), Disabled: busy, OnClick: func() { st.askLocal.Set(true) }})
				case "missing":
					kit.Button(app, kit.ButtonProps{Key: "voice-install", Label: tr("settings.voice.install"), Disabled: busy, OnClick: func() {
						args := map[string]any{}
						if id := st.setup().local(st.picked.Peek()).ID; id != "" {
							args["model"] = id
						}
						st.act("voice.install", args, time.Minute, nil)
					}})
				}
			})
		})
	})
}

func voiceCloudForm(app *state.App, st *voiceState) {
	field := func(labelKey, key string, draft *ui.Signal[string], placeholder func() string, secret bool) {
		ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
			ui.Text(tr(labelKey)).Style(
				s.FontSize(kit.Type(app).Meta),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			input := ui.TextInput(draft)
			if secret {
				input.Password(true)
			}
			input.Placeholder(placeholder)
			input.OnSubmit(st.save)
			input.Key(key).Label(tr(labelKey)).Style(s.Of(kit.Input(app), s.Width(s.Fill), s.Font(theme.MonoFont)))
		})
	}
	ui.Column().Style(s.Width(s.Fill), s.Padding(12, 14), s.Gap(12)).Children(func() {
		field("settings.voice.baseURL", "voice-base-url", st.baseURL, func() string { return "https://api.openai.com/v1" }, false)
		field("settings.voice.model", "voice-model", st.model, func() string { return "gpt-4o-mini-transcribe" }, false)
		field("settings.voice.apiKey", "voice-api-key", st.apiKey, func() string {
			if st.setup().hasKey() {
				return i18n.T("settings.voice.keySaved")
			}
			return ""
		}, true)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
			ui.Show(func() bool { return st.setup().Cloud != nil }, func() {
				kit.Button(app, kit.ButtonProps{Key: "voice-forget", Label: tr("settings.voice.forget"), Disabled: func() bool { return st.busy.Get() }, OnClick: func() { st.askCloud.Set(true) }})
			})
			kit.Button(app, kit.ButtonProps{Key: "voice-cloud-save", Label: func() string {
				if st.setup().Backend == "cloud" {
					return i18n.T("settings.voice.save")
				}
				return i18n.T("settings.voice.saveAndUse")
			}, Disabled: func() bool { return !st.canSave() }, OnClick: st.save})
		})
	})
}

func voiceChoice(app *state.App, id string, label, hint func() string, options func() []string, labelOf func(string) string, value func() string, pick func(string)) {
	choose := func(next string) {
		if next != value() {
			pick(next)
		}
	}
	settingRow(app, id, label, hint, func() {
		ui.Show(func() bool { return voiceFitsJoined(options(), labelOf) }, func() {
			segmentedChoice(app, id, options, labelOf, value, choose)
		}, func() {
			kit.Dropdown(app, "setting-select:"+id, func() string { return labelOf(value()) }, func(menu *ui.Menu) {
				for _, o := range options() {
					menu.Item(labelOf(o)).Checked(value() == o).OnClick(func() { choose(o) })
				}
			}).Label(label).Style(s.MaxWidth(320))
		})
	})
}

func voiceFitsJoined(options []string, labelOf func(string) string) bool {
	width := 0
	for _, option := range options {
		for _, r := range labelOf(option) {
			width++
			if (r >= 0x2e80 && r <= 0x9fff) || (r >= 0xac00 && r <= 0xd7af) || (r >= 0xf900 && r <= 0xfaff) || (r >= 0xff00 && r <= 0xffef) {
				width++
			}
		}
	}
	return len(options) <= voiceSegmentChoice && width <= voiceSegmentChars
}

func segmentedChoice(app *state.App, id string, options func() []string, labelOf func(string) string, get func() string, pick func(string)) {
	ui.DynamicOn(func() string { return strings.Join(options(), "\x00") }, func(string) {
		segmented(app, "setting-choice:"+id, ui.Untrack(options), labelOf, get, pick)
	})
}
