package settings

import (
	"context"
	"strconv"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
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
	return []searchRow{
		{id: "voice.dictation", labelKey: "settings.voice.dictation", hintKey: "settings.voice.cloudHint", keywords: "voice dictation microphone speech 语音 口述 麦克风"},
	}
}

type voiceModelInfo struct {
	ID         string  `json:"id"`
	Title      string  `json:"title"`
	DownloadGb float64 `json:"downloadGb"`
	DiskGb     float64 `json:"diskGb"`
}

type voiceInstall struct {
	Phase string  `json:"phase"`
	Line  *string `json:"line"`
}

type voiceCloud struct {
	BaseURL string `json:"baseURL"`
	Model   string `json:"model"`
	HasKey  bool   `json:"hasKey"`
}

type voiceSetup struct {
	LocalSupported bool             `json:"localSupported"`
	LocalInstalled bool             `json:"localInstalled"`
	LocalModel     string           `json:"localModel"`
	LocalModels    []voiceModelInfo `json:"localModels"`
	Install        voiceInstall     `json:"install"`
	Backend        string           `json:"backend"`
	Cloud          *voiceCloud      `json:"cloud"`
	Blocked        *string          `json:"blocked"`
}

type voiceStatus struct {
	Up        bool        `json:"up"`
	Ready     bool        `json:"ready"`
	Model     *string     `json:"model"`
	Error     *string     `json:"error"`
	Available bool        `json:"available"`
	Setup     *voiceSetup `json:"setup"`
}

type voiceState struct {
	load       *loader[voiceStatus]
	backend    *ui.Signal[string]
	baseURL    *ui.Signal[string]
	model      *ui.Signal[string]
	apiKey     *ui.Signal[string]
	localModel *ui.Signal[string]
	busy       *ui.Signal[bool]
	err        *ui.Signal[string]
	askLocal   *ui.Signal[bool]
	askCloud   *ui.Signal[bool]

	synced      bool
	seenBackend string
	seenBase    string
	seenModel   string
	seenLocal   string
}

func voiceFor(m *model) *voiceState {
	return m.stateOf("voice", func() any {
		app := m.app
		st := &voiceState{
			load:       newLoader[voiceStatus](app, "voice.status", nil),
			backend:    ui.NewSignal(""),
			baseURL:    ui.NewSignal(""),
			model:      ui.NewSignal(""),
			apiKey:     ui.NewSignal(""),
			localModel: ui.NewSignal(""),
			busy:       ui.NewSignal(false),
			err:        ui.NewSignal(""),
			askLocal:   ui.NewSignal(false),
			askCloud:   ui.NewSignal(false),
		}
		return st
	}).(*voiceState)
}

func (st *voiceState) act(op string, args map[string]any, ok func(), fail func()) {
	st.busy.Set(true)
	st.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var out voiceStatus
		err := st.load.app.Client.Request(ctx, op, args, &out)
		st.load.app.Post(func() {
			st.busy.Set(false)
			if err != nil {
				st.err.Set(errorText(err))
				if fail != nil {
					fail()
				}
				return
			}
			st.load.data.Set(out)
			st.load.err.Set("")
			st.load.loaded.Set(1)
			if ok != nil {
				ok()
			}
		})
	}()
}

func syncVoice(st *voiceState) {
	cur := st.load.data.Peek()
	setup := cur.Setup
	if setup == nil {
		return
	}
	serverBase, serverModel := "", ""
	if setup.Cloud != nil {
		serverBase = setup.Cloud.BaseURL
		serverModel = setup.Cloud.Model
	}
	if !st.synced {
		st.backend.Set(setup.Backend)
		st.baseURL.Set(serverBase)
		st.model.Set(serverModel)
		st.localModel.Set(setup.LocalModel)
		st.synced = true
	} else {
		if st.backend.Peek() == st.seenBackend {
			st.backend.Set(setup.Backend)
		}
		if st.baseURL.Peek() == st.seenBase {
			st.baseURL.Set(serverBase)
		}
		if st.model.Peek() == st.seenModel {
			st.model.Set(serverModel)
		}
		if st.localModel.Peek() == st.seenLocal {
			st.localModel.Set(setup.LocalModel)
		}
	}
	st.seenBackend = setup.Backend
	st.seenBase = serverBase
	st.seenModel = serverModel
	st.seenLocal = setup.LocalModel
}

func voiceView(app *state.App, m *model) {
	st := voiceFor(m)
	st.load.ensure()
	ui.Watch(func() string {
		cur := st.load.data.Get()
		sp := cur.Setup
		if sp == nil {
			return ""
		}
		cloud := ""
		if sp.Cloud != nil {
			cloud = sp.Cloud.BaseURL + "|" + sp.Cloud.Model
		}
		return sp.Backend + "|" + cloud + "|" + sp.LocalModel
	}, func(_, _ string) {
		syncVoice(st)
	})
	ui.Show(func() bool { return st.load.loaded.Get() == 1 }, func() {
		voiceBody(app, st)
	}, func() {
		loaderStatus(app, st.load, "voice", "settings.about.loadFailed", func() { st.load.reset() })
	})
}

func voiceBody(app *state.App, st *voiceState) {
	sz := typeScale(app)
	status := func() voiceStatus { return st.load.data.Get() }
	setup := func() *voiceSetup { return status().Setup }
	if st.load.data.Peek().Setup == nil {
		model := ""
		if cur := st.load.data.Peek().Model; cur != nil {
			model = *cur
		}
		if model == "" {
			model = i18n.T("settings.voice.unavailable")
		}
		ui.Text(func() string { return model }).Style(
			s.FontSize(sz.Body), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		return
	}
	shown := func() string {
		if b := st.backend.Get(); b != "" {
			return b
		}
		if sp := setup(); sp != nil {
			return sp.Backend
		}
		return "off"
	}
	size := func() float64 {
		id := st.localModel.Get()
		if sp := setup(); sp != nil {
			for _, m := range sp.LocalModels {
				if m.ID == id && m.DownloadGb > 0 {
					return m.DownloadGb
				}
			}
		}
		return 4.0
	}
	stateHint := func() string {
		s0 := status()
		sp := s0.Setup
		if sp == nil {
			return ""
		}
		switch shown() {
		case "off":
			if sp.LocalSupported {
				return i18n.T("settings.voice.offHint")
			}
			return i18n.T("settings.voice.localUnsupported")
		case "local":
			if !sp.LocalInstalled {
				if sp.Install.Phase == "running" {
					return i18n.T("settings.voice.localInstalling")
				}
				return i18n.T("settings.voice.localNeeded")
			}
		case "cloud":
			if sp.Cloud == nil || !sp.Cloud.HasKey {
				return i18n.T("settings.voice.cloudNeeded")
			}
		}
		if s0.Ready {
			model := ""
			if s0.Model != nil {
				model = *s0.Model
			}
			return tf("settings.voice.ready", "model", model)
		}
		if s0.Error != nil && *s0.Error != "" {
			return *s0.Error
		}
		return i18n.T("settings.voice.starting")
	}

	confirmDialog(app, "voice-uninstall", st.askLocal,
		func() string { return i18n.T("settings.voice.uninstall") },
		func() string { return i18n.T("settings.voice.uninstallAsk") },
		func() string { return i18n.T("settings.voice.uninstall") }, true,
		func() { st.act("voice.uninstall", nil, nil, nil) })
	confirmDialog(app, "voice-forget", st.askCloud,
		func() string { return i18n.T("settings.voice.forget") },
		func() string { return i18n.T("settings.voice.forgetAsk") },
		func() string { return i18n.T("settings.voice.forget") }, true,
		func() {
			st.act("voice.forgetCloud", nil, func() {
				st.baseURL.Set("")
				st.model.Set("")
				st.apiKey.Set("")
				st.backend.Set("off")
			}, nil)
		})

	settingGroup(app, "",
		func() {
			ui.Watch(st.backend.Get, func(v, _ string) {
				if v == "" {
					return
				}
				sp := st.load.data.Peek().Setup
				if sp == nil || sp.Backend == v {
					return
				}
				if v == "cloud" && (sp.Cloud == nil || !sp.Cloud.HasKey) {
					return
				}
				st.act("voice.configure", map[string]any{"backend": v}, nil, func() {
					if cur := st.load.data.Peek().Setup; cur != nil {
						st.backend.Set(cur.Backend)
					}
				})
			})
			settingRow(app, "voice.dictation", tr("settings.voice.dictation"), stateHint, func() {
				choice := ui.SelectNamed(st.backend, func() []string {
					sp := st.load.data.Peek().Setup
					opts := []string{"off"}
					local := false
					if sp != nil {
						local = sp.LocalSupported || sp.Backend == "local"
					}
					if local {
						opts = append(opts, "local")
					}
					return append(opts, "cloud")
				}, labelOfT("settings.voice.backend_")).Key("voice-backend").
					Label(tr("settings.voice.dictation")).Style(selectStyle(app))
				choice.Disabled(st.busy)
				squareIconButton(app, "voice-refresh", "repeat", tr("settings.voice.refresh"), func() {
					st.load.reload()
				})
			})
		},
	)

	ui.Show(func() bool {
		sp := setup()
		return sp != nil && (shown() == "local" || sp.LocalInstalled || sp.Install.Phase == "running")
	}, func() {
		settingGroup(app, "settings.voice.backend_local",
			func() {
				models := func() []voiceModelInfo {
					if s2 := setup(); s2 != nil {
						return s2.LocalModels
					}
					return nil
				}
				ui.Show(func() bool { return len(models()) > 1 }, func() {
					settingRow(app, "voice-local-model", tr("settings.voice.localModel"), tr("settings.voice.localModelHint"), func() {
						ui.SelectNamed(st.localModel, func() []string {
							var out []string
							if s2 := st.load.data.Peek().Setup; s2 != nil {
								for _, m := range s2.LocalModels {
									out = append(out, m.ID)
								}
							}
							return out
						}, func(id string) string {
							if s2 := st.load.data.Peek().Setup; s2 != nil {
								for _, m := range s2.LocalModels {
									if m.ID == id {
										return m.Title
									}
								}
							}
							return id
						}).Key("voice-local-model").Label(tr("settings.voice.localModel")).Style(selectStyle(app))
					})
				}, func() {})
			},
			func() {
				settingRow(app, "voice-local", func() string {
					sp := setup()
					if sp == nil {
						return ""
					}
					id := st.localModel.Get()
					for _, m := range sp.LocalModels {
						if m.ID == id {
							return m.Title
						}
					}
					return i18n.T("settings.voice.localTitle")
				}, func() string {
					sp := setup()
					if sp == nil {
						return ""
					}
					install := sp.Install
					current := sp.LocalInstalled && (sp.LocalModel == "" || sp.LocalModel == st.localModel.Get())
					if install.Phase == "running" {
						if install.Line != nil && *install.Line != "" {
							return *install.Line
						}
						return i18n.T("settings.voice.installing")
					}
					if install.Phase == "failed" && !current {
						line := ""
						if install.Line != nil {
							line = *install.Line
						}
						return tf("settings.voice.failed", "line", line)
					}
					if current {
						return tf("settings.voice.installed", "size", strconv.FormatFloat(size(), 'f', 1, 64))
					}
					if !sp.LocalSupported {
						return i18nS("settings.voice.localUnsupported")
					}
					if sp.Blocked != nil && *sp.Blocked != "" {
						return *sp.Blocked
					}
					if sp.LocalInstalled {
						return tf("settings.voice.localHint", "size", strconv.FormatFloat(size(), 'f', 1, 64))
					}
					return tf("settings.voice.localHint", "size", strconv.FormatFloat(size(), 'f', 1, 64))
				}, func() {
					ui.DynamicOn(func() string {
						sp := setup()
						if sp == nil {
							return ""
						}
						current := sp.LocalInstalled && (sp.LocalModel == "" || sp.LocalModel == st.localModel.Get())
						blocked := sp.Blocked != nil && *sp.Blocked != ""
						return strconv.FormatBool(current) + "|" + sp.Install.Phase + "|" + strconv.FormatBool(blocked)
					}, func(string) {
						sp := st.load.data.Peek().Setup
						if sp == nil {
							return
						}
						current := sp.LocalInstalled && (sp.LocalModel == "" || sp.LocalModel == st.localModel.Peek())
						if sp.Install.Phase == "running" {
							ui.Text(tr("settings.voice.installing")).Style(
								s.FontSize(sz.Meta),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						} else if current {
							settingButton(app, "voice-uninstall", tr("settings.voice.uninstall"), false,
								func() bool { return st.busy.Get() }, func() {
									st.askLocal.Set(true)
								})
						} else if sp.Blocked == nil || *sp.Blocked == "" {
							settingButton(app, "voice-install", tr("settings.voice.install"), true,
								func() bool { return st.busy.Get() }, func() {
									id := st.localModel.Peek()
									if id == "" {
										id = sp.LocalModel
									}
									args := map[string]any{}
									if id != "" {
										args["model"] = id
									}
									st.act("voice.install", args, nil, nil)
								})
						}
					})
				})
			},
		)
	}, func() {})

	ui.Show(func() bool {
		sp := setup()
		return sp != nil && (shown() == "cloud" || sp.Cloud != nil)
	}, func() {
		settingStackRow(app, "voice-cloud", tr("settings.voice.cloudTitle"), tr("settings.voice.cloudHint"), func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
				field := func(labelKey, key string, sig *ui.Signal[string], placeholder func() string, secret bool) {
					ui.Column().Style(s.Width(s.Fill), s.Gap(3)).Children(func() {
						ui.Text(tr(labelKey)).Style(
							s.FontSize(sz.Meta),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						input := ui.TextInput(sig)
						if secret {
							input.Password(true)
						}
						if placeholder != nil {
							input.Placeholder(placeholder)
						}
						input.Label(tr(labelKey))
						input.Key(key)
						input.Style(s.Of(inputStyle(app), s.Width(s.Fill)))
					})
				}
				field("settings.voice.baseURL", "voice-base-url", st.baseURL,
					func() string { return "https://api.openai.com/v1" }, false)
				field("settings.voice.model", "voice-model", st.model,
					func() string { return "gpt-4o-mini-transcribe" }, false)
				hasKey := func() bool {
					sp := setup()
					return sp != nil && sp.Cloud != nil && sp.Cloud.HasKey
				}
				field("settings.voice.apiKey", "voice-api-key", st.apiKey, func() string {
					if hasKey() {
						return i18n.T("settings.voice.keySaved")
					}
					return ""
				}, true)
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
					ui.Show(hasKey, func() {
						settingButton(app, "voice-forget", tr("settings.voice.forget"), false,
							func() bool { return st.busy.Get() }, func() {
								st.askCloud.Set(true)
							})
					}, func() {})
					saveLabel := func() string {
						sp := setup()
						if sp != nil && sp.Backend == "cloud" {
							return i18n.T("settings.voice.save")
						}
						return i18n.T("settings.voice.saveAndUse")
					}
					settingButton(app, "voice-cloud-save", saveLabel, true, func() bool {
						if st.busy.Get() {
							return true
						}
						return st.baseURL.Get() == "" || st.model.Get() == "" || (st.apiKey.Get() == "" && !hasKey())
					}, func() {
						args := map[string]any{
							"backend": "cloud",
							"baseURL": st.baseURL.Peek(),
							"model":   st.model.Peek(),
						}
						if key := st.apiKey.Peek(); key != "" {
							args["apiKey"] = key
						}
						st.act("voice.configure", args, func() { st.apiKey.Set("") }, nil)
					})
				})
			})
		})
	}, func() {})

	ui.Show(func() bool { return st.err.Get() != "" }, func() {
		ui.Text(func() string { return st.err.Get() }).Style(
			s.FontSize(sz.Meta), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
	}, func() {})
}

func i18nS(key string) string {
	return i18n.T(key)
}
