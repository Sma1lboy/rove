package settings

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func init() {
	registerSection(sectionDef{
		id:          "engines",
		icon:        "robot",
		view:        enginesView,
		search:      enginesSearch,
		searchModel: enginesSearchModel,
	})
}

func enginesSearch() []searchRow {
	return []searchRow{
		{id: "engines.list", labelKey: "settings.engines.list", hintKey: "settings.engines.hint", keywords: "engines agents claude codex gemini opencode 引擎 智能体"},
		{id: "engines.integrations", labelKey: "settings.engines.integrationsTitle", hintKey: "settings.engines.integrationsHint", keywords: "hooks integrations install uninstall activity 钩子 接入 引擎"},
		{id: "engines.skill", labelKey: "settings.engines.skillTitle", hintKey: "settings.engines.skillHint", keywords: "skill engines rove 技能 引擎"},
		{id: "engines.permissionBypass", labelKey: "settings.engines.permissionBypass", hintKey: "settings.engines.permissionBypassHint", keywords: "permission bypass skip prompts 权限 跳过 确认"},
		{id: "engines.absent", labelKey: "settings.engines.notInstalled", keywords: "missing install unavailable 未安装 不可用 安装 引擎"},
		{id: "engines.profiles", labelKey: "settings.engines.profiles", hintKey: "settings.engines.profilesNone", keywords: "profiles engine account 配置档 登录"},
	}
}

func enginesSearchModel(m *model) []searchRow {
	es := enginesFor(m)
	es.ensure()
	data := es.data.Get()
	rows := make([]searchRow, 0, len(data.Engines))
	for _, e := range data.Engines {
		engine := e
		rows = append(rows, searchRow{
			id:       "engines.item:" + engine.ID,
			label:    func() string { return engine.Name },
			hint:     func() string { return engine.ID },
			keywords: "engine agent " + engine.ID + " " + engine.Name,
		})
	}
	return rows
}

func enginesView(app *state.App, m *model) {
	es := enginesFor(m)
	if c := ui.Current(); c != nil {
		es.ctx = c
	}
	es.ensure()
	ui.Show(func() bool { return es.loaded.Get() == 1 }, func() {
		enginesBody(app, m, es)
	}, func() {
		enginesStatus(app, es)
	})
}

func enginesStatus(app *state.App, es *engineState) {
	sz := typeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
		ui.Show(func() bool { return es.loaded.Get() == 0 }, func() {
			ui.Text(tr("settings.loading")).Style(
				s.FontSize(sz.Body),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}, func() {
			ui.Text(func() string { return tf("settings.engines.loadFailed", "error", es.err.Get()) }).Style(
				s.FontSize(sz.Body), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			settingButton(app, "engines-retry", tr("settings.retry"), false, nil, func() {
				es.err.Set("")
				es.loaded.Set(0)
				go es.load()
			})
		})
	})
}

func enginesBody(app *state.App, m *model, es *engineState) {
	sz := typeScale(app)
	engineEditDialog(app, es)
	listed := func() []engineInfo {
		var out []engineInfo
		for _, e := range es.ordered() {
			if e.listed() {
				out = append(out, e)
			}
		}
		return out
	}
	absent := func() []engineInfo {
		var out []engineInfo
		for _, e := range es.ordered() {
			if !e.listed() {
				out = append(out, e)
			}
		}
		return out
	}

	listCol := ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
		ui.Column().Style(
			s.Width(s.Fill), s.Radius(10), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Surface }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Show(func() bool { return len(listed()) == 0 }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(12, 14)).Children(func() {
					ui.Text(tr("settings.engines.empty")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.For(listed, func(e engineInfo) string { return e.ID }, func(e engineInfo) {
					engineRow(app, es, e, listed)
				})
			})
		})
		ui.Text(func() string {
			return i18n.T("settings.engines.hint") + i18n.T("settings.engines.orderHint")
		}).Style(
			s.FontSize(sz.Meta), s.PaddingLeft(14), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	registerRowRef(app, "engines.list", &listCol)

	checkHighlight := func(v string) {
		id, ok := strings.CutPrefix(v, "engines.item:")
		if !ok {
			return
		}
		for _, e := range es.data.Peek().Engines {
			if e.ID == id && !e.listed() {
				es.absentOpen.Set(true)
				return
			}
		}
	}
	checkHighlight(m.highlight.Peek())
	ui.Watch(func() string { return m.highlight.Get() }, func(v, _ string) { checkHighlight(v) })

	ui.Show(func() bool { return len(absent()) > 0 }, func() {
		ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
			headHovered := ui.NewSignal(false)
			head := ui.Row().Style(
				s.Width(s.Fill), s.MinHeight(28), s.Padding(0, 14), s.Gap(6), s.Align(s.Center),
				s.Cursor(s.CursorPointer), s.Radius(6),
				s.Background(func() s.Color {
					if headHovered.Get() {
						return app.Palette.Get().Hover
					}
					return s.Transparent
				}),
			).OnHover(headHovered.Set).OnClick(func() {
				es.absentOpen.Set(!es.absentOpen.Peek())
			}).Key("engines-absent-toggle").Role(ui.RoleButton).
				Label(func() string {
					return tf("settings.engines.notInstalledCount", "count", strconv.Itoa(len(absent())))
				}).Expanded(func() bool { return es.absentOpen.Get() }).Children(func() {
				ui.Dynamic(func() {
					iconName := "chevron-right"
					if es.absentOpen.Get() {
						iconName = "chevron-down"
					}
					navIcon(iconName).Style(
						s.Width(14), s.Height(14), s.Shrink(0),
						s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
					)
				})
				ui.Text(func() string {
					return tf("settings.engines.notInstalledCount", "count", strconv.Itoa(len(absent())))
				}).Style(
					s.FontSize(sz.Meta), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			})
			registerRowRef(app, "engines.absent", &head)
			ui.Show(func() bool { return es.absentOpen.Get() }, func() {
				ui.Column().Style(
					s.Width(s.Fill), s.Radius(10), s.Overflow(s.Clip),
					s.Background(func() s.Color { return app.Palette.Get().Surface }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				).Children(func() {
					ui.For(absent, func(e engineInfo) string { return e.ID }, func(e engineInfo) {
						withDivider(app, func() bool { return absent()[0].ID == e.ID }, func() {
							engineAbsentRow(app, es, e)
						})
					})
				})
			}, func() {})
		})
	}, func() {})

	skillable := func() []engineInfo {
		var out []engineInfo
		for _, e := range listed() {
			if e.Skill != "unsupported" {
				out = append(out, e)
			}
		}
		return out
	}
	installedSkill := func() int {
		n := 0
		for _, e := range skillable() {
			if e.Skill == "installed" {
				n++
			}
		}
		return n
	}
	settingGroupFoot(app, "settings.engines.skillTitle", tr("settings.engines.skillHint"), func() {
		settingRow(app, "engines.skill", func() string {
			list := skillable()
			if len(list) == 0 {
				return i18n.T("settings.engines.noSkillable")
			}
			return tf("settings.engines.skillCount",
				"installed", strconv.Itoa(installedSkill()),
				"total", strconv.Itoa(len(list)))
		}, nil, func() {
			ui.Show(func() bool { return len(skillable()) > 0 && installedSkill() < len(skillable()) }, func() {
				settingButton(app, "engines-skill-install", func() string {
					return tf("settings.engines.skillInstallN", "count", strconv.Itoa(len(skillable())-installedSkill()))
				}, true, nil, func() { es.installSkill() })
			}, func() {
				ui.Show(func() bool { return len(skillable()) > 0 }, func() {
					ui.Text(tr("settings.engines.upToDate")).Style(
						s.FontSize(sz.Meta),
						s.TextColor(func() s.Color { return app.Palette.Get().Success }),
					)
				}, func() {})
			})
		})
	})

	ui.Show(func() bool { return len(hookedEngines(es)) > 0 }, func() {
		integrationsGroup := settingGroup(app, "settings.engines.integrationsTitle", func() {
			settingRow(app, "engines.integrations", func() string {
				current, total, _ := integrationCounts(es)
				return tf("settings.engines.integrationsSummary", "installed", strconv.Itoa(current), "total", strconv.Itoa(total))
			}, tr("settings.engines.integrationsHint"), func() {
				ui.Row().Style(s.Align(s.Center), s.Gap(8)).Children(func() {
					ui.Show(func() bool {
						_, _, needInstall := integrationCounts(es)
						return needInstall > 0
					}, func() {
						settingButton(app, "engines-integrations-install", func() string {
							_, _, count := integrationCounts(es)
							return tf("settings.engines.integrationsInstall", "count", strconv.Itoa(count))
						}, true, func() bool { return es.integrationsBusy.Get() }, func() {
							es.runIntegrations("engines.hooks.install")
						})
					}, func() {
						ui.Text(tr("settings.engines.integrationsUpToDate")).Style(
							s.FontSize(sz.Meta),
							s.TextColor(func() s.Color { return app.Palette.Get().Success }),
						)
					})
					ui.Show(func() bool { return onDiskHooks(es) > 0 }, func() {
						settingButton(app, "engines-integrations-remove", func() string {
							return tf("settings.engines.integrationsRemove", "count", strconv.Itoa(onDiskHooks(es)))
						}, false, func() bool { return es.integrationsBusy.Get() }, func() {
							es.runIntegrations("engines.hooks.uninstall")
						})
					}, func() {})
				})
			})
		})
		registerRowRef(app, "engines.integrations", &integrationsGroup)
	}, func() {})

	settingGroup(app, "settings.engines.permissionTitle", func() {
		m.toggleRow(app, "engines.permissionBypass", "settings.engines.permissionBypass", "settings.engines.permissionBypassHint",
			"permissionBypass", true)
	})
}

func hookedEngines(es *engineState) []engineInfo {
	var out []engineInfo
	for _, e := range es.data.Get().Engines {
		if e.Hooks != "unsupported" {
			out = append(out, e)
		}
	}
	return out
}

func integrationCounts(es *engineState) (installed, total, needInstall int) {
	for _, e := range hookedEngines(es) {
		if e.BinaryFound != nil && !*e.BinaryFound {
			continue
		}
		total++
		if e.Hooks == "installed" {
			installed++
		}
	}
	return installed, total, total - installed
}

func onDiskHooks(es *engineState) int {
	n := 0
	for _, e := range hookedEngines(es) {
		if e.Hooks != "not-installed" {
			n++
		}
	}
	return n
}

func engineRow(app *state.App, es *engineState, e engineInfo, listed func() []engineInfo) {
	sz := typeScale(app)
	pos := func() int {
		for i, it := range listed() {
			if it.ID == e.ID {
				return i
			}
		}
		return -1
	}
	expanded := func() bool { return es.expanded.Get() == e.ID }
	enabledSig := ui.NewSignal(e.Enabled)
	ui.Watch(enabledSig.Get, func(v, _ bool) {
		if cur, ok := es.find(e.ID); ok && cur.Enabled != v {
			es.run("engine.setEnabled", map[string]any{"id": e.ID, "enabled": v}, nil)
		}
	})
	ui.Watch(func() bool {
		cur, ok := es.find(e.ID)
		if !ok {
			return false
		}
		return cur.Enabled
	}, func(v, _ bool) {
		if enabledSig.Peek() != v {
			enabledSig.Set(v)
		}
	})

	rowCol := ui.Column().Style(s.Width(s.Fill)).Children(func() {
		ui.Show(func() bool { return pos() > 0 }, func() {
			ui.Row().Style(s.Width(s.Fill), s.Padding(0, 14)).Children(func() {
				ui.Box().Style(
					s.Width(s.Fill), s.Height(1),
					s.Background(func() s.Color { return app.Palette.Get().LineFaint }),
				)
			})
		}, func() {})
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(54), s.Padding(8, 10), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Row().Style(s.Width(48), s.Gap(0), s.Align(s.Center)).Children(func() {
				ui.Show(func() bool { return pos() > 0 }, func() {
					smallIconButton(app, "engine-up:"+e.ID, "arrow-up",
						func() string { return i18n.T("settings.engines.moveUp") },
						func() { es.move(e.ID, -1) })
				}, func() { ui.Box().Style(s.Width(24), s.Height(24)) })
				ui.Show(func() bool { return pos() >= 0 && pos() < len(listed())-1 }, func() {
					smallIconButton(app, "engine-down:"+e.ID, "arrow-down",
						func() string { return i18n.T("settings.engines.moveDown") },
						func() { es.move(e.ID, 1) })
				}, func() { ui.Box().Style(s.Width(24), s.Height(24)) })
			})
			btn := ui.Box().Style(
				s.Grow(1), s.MinWidth(0), s.Padding(4, 4), s.Radius(6), s.Cursor(s.CursorPointer),
				s.Background(s.Transparent),
			).OnClick(func() {
				if es.expanded.Peek() == e.ID {
					es.expanded.Set("")
				} else {
					es.expanded.Set(e.ID)
				}
			}).Key("engine-open:" + e.ID).Role(ui.RoleButton).Label(func() string { return e.Name }).
				Expanded(expanded)
			btn.Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(10)).Children(func() {
					engineIconView(app, es, e, 28)
					ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(2)).Children(func() {
						ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(6)).Children(func() {
							ui.Text(e.Name).Style(
								s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
								s.TextColor(func() s.Color {
									p := app.Palette.Get()
									if e.Enabled {
										return p.Ink
									}
									return p.Muted
								}),
							)
							if e.RenamedFrom != nil && *e.RenamedFrom != "" {
								old := *e.RenamedFrom
								ui.Text(func() string { return tf("settings.engines.renamedFrom", "name", old) }).Style(
									s.FontSize(sz.Meta), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							} else if e.Custom {
								ui.Text(tr("settings.engines.customTag")).Style(
									s.FontSize(sz.Meta), s.SingleLine(true),
									s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
								)
							}
							ui.Show(func() bool { return e.IsDefault }, func() {
								ui.Box().Style(
									s.Padding(1, 6), s.Radius(8),
									s.Background(func() s.Color { return app.Palette.Get().Accent }),
								).Children(func() {
									ui.Text(tr("settings.engines.defaultMark")).Style(
										s.FontSize(sz.Meta), s.FontWeight(s.Medium),
										s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
									)
								})
							}, func() {})
						})
						key, tone := engineHealthOf(e)
						ui.Row().Style(s.Align(s.Center), s.Gap(5)).Children(func() {
							ui.Box().Style(
								s.Width(6), s.Height(6), s.Radius(3),
								s.Background(func() s.Color { return toneColor(app, tone) }),
							)
							ui.Text(func() string { return i18n.T(key) }).Style(
								s.FontSize(sz.Meta), s.SingleLine(true),
								s.TextColor(func() s.Color {
									if tone == toneError {
										return app.Palette.Get().Error
									}
									return app.Palette.Get().Muted
								}),
							)
						})
					})
				})
			})
			ui.Show(func() bool { return e.CanBeDefault && !e.IsDefault && (e.BinaryFound == nil || *e.BinaryFound) }, func() {
				mutedLinkButton(app, "engine-default:"+e.ID, func() string {
					return tf("settings.engines.default", "name", e.Name)
				}, func() {
					es.run("engine.setDefault", map[string]any{"id": e.ID}, nil)
				})
			}, func() {})
			ui.Show(func() bool { return e.listed() && (e.BinaryFound == nil || *e.BinaryFound) }, func() {
				ui.Switch(enabledSig, "").Key("engine-toggle:" + e.ID).
					Label(func() string { return tf("settings.engines.enabled", "name", e.Name) })
			}, func() {})
			ui.Show(func() bool { return !expanded() }, func() {
				smallIconButton(app, "engine-expand:"+e.ID, "chevron-right",
					func() string { return e.Name }, func() { es.expanded.Set(e.ID) })
			}, func() {})
			ui.Show(expanded, func() {
				smallIconButton(app, "engine-expand:"+e.ID, "chevron-down",
					func() string { return e.Name }, func() { es.expanded.Set("") })
			}, func() {})
		})
		ui.Show(expanded, func() {
			engineDetail(app, es, e)
		}, func() {})
	})
	registerRowRef(app, "engines.item:"+e.ID, &rowCol)
}

func toneColor(app *state.App, tone engineTone) s.Color {
	p := app.Palette.Get()
	switch tone {
	case toneReady:
		return p.Success
	case toneAttention:
		return p.Warning
	case toneError:
		return p.Error
	default:
		return p.Subtle
	}
}

func engineDetail(app *state.App, es *engineState, e engineInfo) {
	sz := typeScale(app)
	ui.Column().Style(s.Width(s.Fill), s.Padding(0, 0, 14, 0), s.Gap(0)).Children(func() {
		rowDivider(app)
		ui.Column().Style(s.Width(s.Fill), s.Padding(8, 64, 0, 14), s.Gap(0)).Children(func() {
			factRow(app, "settings.engines.program", func() string {
				if e.BinaryFound != nil && *e.BinaryFound {
					if e.BinaryPath != nil && *e.BinaryPath != "" {
						return *e.BinaryPath
					}
					return e.Binary
				}
				if e.BinaryFound != nil && !*e.BinaryFound {
					return tf("settings.engines.programMissing", "binary", e.Binary)
				}
				return tf("settings.engines.programUnknown", "binary", e.Binary)
			}, nil)
			factRow(app, "settings.engines.command", func() string { return e.Command }, func() {
				linkButton(app, "engine-edit-command:"+e.ID, tr("settings.engines.commandEdit"), func() {
					es.beginEdit("command", e.ID, e.Name, e.Command)
				})
			})
			factRow(app, "settings.engines.signIn", func() string {
				switch e.Login {
				case "yes":
					return i18n.T("settings.engines.signedIn")
				case "no":
					return i18n.T("settings.engines.signedOut")
				default:
					return i18n.T("settings.engines.signInUnknown")
				}
			}, nil)
			if e.Hooks != "installed" || e.ConfigIssue != "" {
				factRow(app, "settings.engines.reporting", func() string {
					if e.ConfigIssue != "" {
						return tf("settings.engines.hooksBlocked", "reason", e.ConfigIssue)
					}
					switch e.Hooks {
					case "outdated":
						return i18n.T("settings.engines.hooksOutdated")
					case "not-installed":
						if e.BinaryFound != nil && !*e.BinaryFound {
							return i18n.T("settings.engines.hooksAwaitEngine")
						}
						return i18n.T("settings.engines.hooksMissing")
					default:
						return i18n.T("settings.engines.hooksUnsupported")
					}
				}, nil)
			}
			if e.Skill == "outdated" || e.Skill == "not-installed" {
				factRow(app, "settings.engines.skill", func() string {
					if e.Skill == "outdated" {
						return i18n.T("settings.engines.skillOutdated")
					}
					return i18n.T("settings.engines.skillMissing")
				}, nil)
			}
			if e.Custom {
				factRow(app, "settings.engines.adapter", func() string {
					if e.Protocol != nil && *e.Protocol != "" {
						return tf("settings.engines.adapterDeclared", "protocol", *e.Protocol)
					}
					return i18n.T("settings.engines.adapterGeneric")
				}, nil)
			}
			if e.Profilable {
				factRow(app, "settings.engines.profiles", func() string {
					if len(e.Profiles) == 0 {
						return i18n.T("settings.engines.profilesNone")
					}
					names := make([]string, 0, len(e.Profiles))
					for _, p := range e.Profiles {
						names = append(names, p.Name)
					}
					return strings.Join(names, ", ")
				}, func() {
					linkButton(app, "engine-profile-add:"+e.ID, tr("settings.engines.profileAdd"), func() {
						es.beginEdit("profile", e.ID, e.Name, "")
					})
				})
				for _, p := range e.Profiles {
					prof := p
					ui.Row().Style(s.Width(s.Fill), s.Padding(0, 0, 4, 96), s.Align(s.Center), s.Gap(6)).Children(func() {
						ui.Text(func() string { return prof.Name }).Style(
							s.Font(theme.MonoFont), s.FontSize(sz.Mono),
							s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
						)
						smallIconButton(app, "engine-profile-remove:"+e.ID+":"+prof.Name, "close",
							func() string { return tf("settings.engines.profileRemove", "name", prof.Name) },
							func() {
								es.run("engine.profile.remove", map[string]any{"name": prof.Name}, nil)
							})
					})
				}
			}
			if e.Custom || e.Customized {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.PaddingTop(8), s.Align(s.Center)).Children(func() {
					if e.Custom {
						linkButton(app, "engine-rename:"+e.ID, tr("settings.engines.rename"), func() {
							es.beginEdit("name", e.ID, e.Name, e.Name)
						})
					}
					resetLabel := tr("settings.engines.reset")
					if e.Custom {
						resetLabel = tr("settings.engines.remove")
					}
					dangerLinkButton(app, "engine-reset:"+e.ID, resetLabel, func() {
						es.run("engine.reset", map[string]any{"id": e.ID}, nil)
					})
				})
			}
		})
	})
}

func factRow(app *state.App, labelKey string, value func() string, extra func()) {
	sz := typeScale(app)
	ui.Row().Style(s.Width(s.Fill), s.MinHeight(30), s.Align(s.Center), s.Gap(12), s.PaddingY(4)).Children(func() {
		ui.Text(tr(labelKey)).Style(
			s.FontSize(sz.Meta), s.Width(84), s.Shrink(0),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
		ui.Text(value).Style(
			s.FontSize(sz.Meta), s.Grow(1), s.MinWidth(0), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		if extra != nil {
			ui.Row().Style(s.Shrink(0)).Children(extra)
		}
	})
}

func linkButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	return linkButtonColor(app, key, label, func() s.Color { return app.Palette.Get().Accent }, onClick)
}

func dangerLinkButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	return linkButtonColor(app, key, label, func() s.Color { return app.Palette.Get().Error }, onClick)
}

func mutedLinkButton(app *state.App, key string, label func() string, onClick func()) ui.Element {
	return linkButtonColor(app, key, label, func() s.Color { return app.Palette.Get().Muted }, onClick)
}

func linkButtonColor(app *state.App, key string, label func() string, fg func() s.Color, onClick func()) ui.Element {
	sz := typeScale(app)
	hovered := ui.NewSignal(false)
	return ui.Row().Style(
		s.Height(22), s.Padding(0), s.Radius(5), s.Align(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).Key(key).Role(ui.RoleButton).Label(label).Children(func() {
		ui.Text(label).Style(
			s.FontSize(sz.Meta), s.FontWeight(s.Medium), s.SingleLine(true),
			s.TextColor(fg),
		)
	})
}

func engineAbsentRow(app *state.App, es *engineState, e engineInfo) {
	sz := typeScale(app)
	row := ui.Row().Style(s.Width(s.Fill), s.Padding(10, 14), s.Gap(12), s.Align(s.Center)).Children(func() {
		engineIconView(app, es, e, 28)
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(2)).Children(func() {
			ui.Text(e.Name).Style(
				s.FontSize(sz.Body), s.FontWeight(s.Medium), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			if e.Install != nil && *e.Install != "" {
				cmd := *e.Install
				ui.Text(func() string { return cmd }).Style(
					s.Font(theme.MonoFont), s.FontSize(sz.Mono), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
			}
		})
		if e.Install != nil && *e.Install != "" {
			cmd := *e.Install
			settingButton(app, "engine-install:"+e.ID, tr("settings.engines.install"), false, nil, func() {
				es.installCommand(cmd)
			})
		}
	})
	registerRowRef(app, "engines.item:"+e.ID, &row)
}

func engineIconView(app *state.App, es *engineState, e engineInfo, size float32) {
	sz := typeScale(app)
	ui.Dynamic(func() {
		icon, ok := es.iconSet.Get()[e.ID]
		if ok && icon.Img != nil {
			img := icon.Img
			ui.Image(func() ui.ImageSource { return img }).Fit(ui.Contain).Style(
				s.Width(size), s.Height(size), s.NoShrink(true),
				s.Opacity(iconOpacity(e.Enabled)),
			)
			return
		}
		if ok && icon.SVG != nil {
			ui.Image(icon.SVG).Fit(ui.Contain).Style(
				s.Width(size), s.Height(size), s.NoShrink(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.Opacity(iconOpacity(e.Enabled)),
			)
			return
		}
		seed := strings.TrimSpace(e.Name)
		letter := "?"
		if seed != "" {
			letter = strings.ToUpper(string([]rune(seed)[0]))
		}
		ui.Box().Style(
			s.Width(size), s.Height(size), s.Radius(size*0.22), s.BorderWidth(1.6),
			s.Align(s.Center), s.Justify(s.Center), s.NoShrink(true),
			s.BorderColor(func() s.Color { return app.Palette.Get().Muted }),
			s.Opacity(iconOpacity(e.Enabled)),
		).Children(func() {
			ui.Text(letter).Style(
				s.Font(theme.MonoFont), s.FontSize(sz.Meta), s.FontWeight(s.Bold),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	})
}

func iconOpacity(enabled bool) float32 {
	if enabled {
		return 1
	}
	return 0.55
}

func engineEditDialog(app *state.App, es *engineState) {
	sz := typeScale(app)
	ui.Dialog(es.editOpen, func(panel ui.Element) {
		panel.Style(
			s.Width(420), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(12), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		title := func() string {
			switch es.editKind.Get() {
			case "name":
				return i18n.T("settings.engines.renameTitle")
			case "command":
				return tf("settings.engines.launchCommandTitle", "name", es.editName.Get())
			case "profile":
				return i18n.T("settings.engines.profileNameTitle")
			}
			return ""
		}
		placeholder := func() string {
			switch es.editKind.Get() {
			case "name":
				return i18n.T("settings.engines.namePlaceholder")
			case "command":
				return i18n.T("settings.engines.commandPlaceholder")
			case "profile":
				return i18n.T("settings.engines.profileNamePlaceholder")
			}
			return ""
		}
		ui.Text(title).Style(
			s.FontSize(sz.Title), s.FontWeight(s.Semibold), s.SingleLine(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
		)
		input := ui.TextInput(es.editText)
		input.Placeholder(placeholder)
		input.Label(title)
		input.OnSubmit(es.saveEdit)
		input.Key("engine-edit-input").Style(s.Of(inputStyle(app), s.Width(s.Fill)))
		input.Focus()
		ui.Show(func() bool { return es.editErr.Get() != "" }, func() {
			ui.Text(func() string { return es.editErr.Get() }).Style(
				s.FontSize(sz.Meta), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
		}, func() {})
		ui.Row().Style(s.Width(s.Fill), s.Justify(s.End), s.Gap(8), s.Align(s.Center)).Children(func() {
			settingButton(app, "engine-edit-cancel", tr("settings.cancel"), false, nil, func() {
				es.editOpen.Set(false)
			})
			settingButton(app, "engine-edit-save", tr("settings.save"), true, nil, es.saveEdit)
		})
	})
}
