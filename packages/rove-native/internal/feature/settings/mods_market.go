package settings

import (
	"strconv"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

func modMarket(app *state.App, m *modsModel, feature func(string)) {
	pagePending(app, m.market, "mod-market", "mods.loadFailed", 3, 28)
	ui.DynamicOn(m.shownFeature, func(shown string) {
		switch shown {
		case "flow":
			modFeature(app, m, shown, func() string { return "GitHub Flow" }, tr("mods.manage.flowMeta"), "brand-github", flowActions)
		case "kanban":
			name := func() string { mod, _ := m.builtin("kanban"); return mod.Name }
			modFeature(app, m, shown, name, tr("mods.builtIn"), "layout-kanban", kanbanActions)
		}
	})
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		ui.Row().Style(s.MinHeight(28), s.Align(s.Center)).Children(func() {
			metaText(app, tr("mods.manage.also"), mutedTone).Style(s.FontWeight(s.Medium))
		})
		ui.Show(func() bool { return m.market.data.Get().Offline }, func() {
			metaText(app, tr("mods.manage.offline"), mutedTone)
		})
		modGrid(func() { marketCards(app, m, feature) })
	})
	installFromGithub(app, m)
}

func marketCards(app *state.App, m *modsModel, preview func(string)) {
	previewButton := func(id string) func() {
		return func() {
			pageButton(app, "mod-preview:"+id, tr("mods.manage.preview"), pageButtonLook{height: 24}, func() { preview(id) })
		}
	}
	ui.Show(func() bool { _, ok := m.entry(flowRef); return ok && m.shownFeature() != "flow" }, func() {
		modCard(app, modCardLook{
			key: "flow", glyph: "brand-github", name: func() string { return "GitHub Flow" },
			meta: func() string {
				if m.flowOn() {
					return i18n.T("mods.manage.installed")
				}
				return i18n.T("mods.manage.byRove")
			},
			about: tr("mods.manage.flowTry"),
		}, previewButton("flow"))
	})
	builtins := func() []string {
		var out []string
		for _, id := range builtinIDs(m) {
			if id != "kanban" || m.shownFeature() != "kanban" {
				out = append(out, id)
			}
		}
		return out
	}
	ui.For(builtins, func(id string) string { return id }, func(id string) {
		if id != "kanban" {
			builtinCard(app, m, id)
			return
		}
		modCard(app, modCardLook{
			key: "kanban", glyph: "layout-kanban", meta: tr("mods.builtIn"), about: tr("mods.manage.kanbanLine"),
			name: func() string { mod, _ := m.builtin(id); return mod.Name },
		}, previewButton("kanban"))
	})
	refs := func() []string {
		var out []string
		for _, entry := range m.market.data.Get().Entries {
			if !strings.EqualFold(entry.Ref, flowRef) {
				out = append(out, entry.Ref)
			}
		}
		return out
	}
	ui.For(refs, func(ref string) string { return ref }, func(ref string) { marketCard(app, m, ref) })
	modCard(app, modCardLook{
		key: "make", glyph: "terminal", name: tr("mods.manage.makeName"),
		meta: tr("mods.manage.makeMeta"), about: tr("mods.manage.makeDesc"),
	}, func() {
		pageButton(app, "mod-make", tr("mods.manage.makeGo"), pageButtonLook{height: 24}, func() {
			feature.OpenNewSession(app, state.NewSessionSeed{Prompt: i18n.Peek("mods.manage.makePrompt"), Ungrouped: true})
		})
	})
}

func marketCard(app *state.App, m *modsModel, ref string) {
	entry := func() marketEntry { found, _ := m.entry(ref); return found }
	modCard(app, modCardLook{
		key:  "market:" + ref,
		name: func() string { return ref[strings.LastIndex(ref, "/")+1:] },
		meta: func() string {
			e := entry()
			if e.FirstParty {
				return i18n.T("mods.manage.byRove")
			}
			owner, _, _ := strings.Cut(ref, "/")
			if e.Stars != nil {
				return owner + " · ★ " + strconv.Itoa(*e.Stars)
			}
			return owner
		},
		about: func() string { return entry().Desc },
	}, func() {
		ui.Show(func() bool { return entry().Installed }, func() {
			metaText(app, tr("mods.manage.installed"), subtleTone).Style(s.NoShrink(true))
		}, func() {
			pageButton(app, "mod-review:"+ref, tr("mods.manage.review"), pageButtonLook{height: 24}, func() { m.askInstall(ref) })
		})
	})
}

func modFeature(app *state.App, m *modsModel, id string, name, meta func() string, glyph string, actions func(*state.App, *modsModel)) {
	panel := ui.Box().Key("mod-feature:" + id)
	wide := func() bool { return panel.Size().Get().Width >= 704 }
	panel.Style(
		modPanel(app), s.Align(s.Start),
		s.Padding(func() float32 { return when(wide(), 20, 16) }),
		s.Gap(func() float32 { return when(wide(), 24, 16) }),
		s.Columns(func() s.TrackList {
			if wide() {
				return s.Tracks(s.Fixed(272), s.Fr(1))
			}
			return s.Tracks(s.Fr(1))
		}),
	).Children(func() {
		ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(12)).Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
				modMark(app, ui.Untrack(name), glyph, "")
				ui.Column().Style(s.Grow(1), s.MinWidth(0)).Children(func() {
					modName(app, name)
					metaText(app, meta, subtleTone).Style(s.SingleLine(true)).TooltipTruncated()
				})
			})
			ui.Text(tr("mods.manage."+id+"Line")).Style(
				s.FontSize(pageScale(app).Title), s.FontWeight(s.Semibold), s.LineHeight(theme.BodyLineHeight),
				s.TextColor(paint(app, inkTone)),
			)
			metaText(app, tr("mods.manage."+id+"Desc"), mutedTone)
			actions(app, m)
		})
		exampleBoard(app, id, name)
	})
}

func actionsRow(buttons func()) {
	ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.GapX(16), s.GapY(8), s.Align(s.Center)).Children(buttons)
}

func flowActions(app *state.App, m *modsModel) {
	actionsRow(func() {
		ui.Show(m.flowOn, func() {
			metaText(app, tr("mods.manage.installed"), successTone)
		}, func() {
			pageButton(app, "mod-flow-install", tr("mods.manage.review"), pageButtonLook{tone: "primary"}, func() { m.askInstall(flowRef) })
		})
		manifestLink(app, m, "mod-flow-manifest", tr("mods.manage.manifest"), flowRef)
	})
	metaText(app, tr("mods.manage.needsGithub"), mutedTone)
}

func manifestLink(app *state.App, m *modsModel, key string, label func() string, spec string) {
	bareButton(key, label, nil, func() { m.ctx.OpenURL(manifestURL(spec)) }).
		Role(ui.RoleLink).Style(s.Gap(4), s.AlignSelf(s.Start)).Children(func() {
		metaText(app, label, linkTone).Style(s.GroupHover(s.Underline(true)))
		icons.Icon("external-link").Style(s.Width(12), s.Height(12), s.TextColor(paint(app, linkTone)))
	})
}

func kanbanActions(app *state.App, m *modsModel) {
	flip := func(on bool) func() {
		return func() { m.setBuiltin("kanban", on, func() {}) }
	}
	actionsRow(func() {
		ui.Show(func() bool { mod, _ := m.builtin("kanban"); return mod.Installed }, func() {
			pageButton(app, "mod-kanban-open", tr("mods.manage.open"), pageButtonLook{tone: "primary"}, func() { app.Page.Set("kanban") })
			pageLink(app, "mod-kanban-off", tr("mods.manage.turnOff"), nil, flip(false))
		}, func() {
			pageButton(app, "mod-kanban-on", tr("mods.manage.enable"), pageButtonLook{tone: "primary"}, flip(true))
		})
	})
}

type boardCard struct {
	ref  string
	tone func(p theme.Palette) s.Color
}

func accentTone(p theme.Palette) s.Color { return p.Accent }

var exampleCards = map[string][]boardCard{
	"flow":   {{"#231", accentTone}, {"#228", func(p theme.Palette) s.Color { return p.Error }}, {"#226", successTone}},
	"kanban": {{"01", mutedTone}, {"02", accentTone}, {"03", successTone}},
}

func exampleBoard(app *state.App, id string, name func() string) {
	picked := ui.NewSignal(-1)
	copyOf := func(part string, n int) func() string { return tr("mods.manage." + id + part + strconv.Itoa(n)) }
	board := ui.Column()
	board.Style(
		s.Width(s.Fill), s.MinWidth(0), s.Gap(12), s.Padding(12), s.Radius(12), s.BorderWidth(1),
		s.Background(paint(app, func(p theme.Palette) s.Color { return p.Paper })),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color { return p.Line })),
	).Children(func() {
		ui.Row().Style(s.Width(s.Fill), s.Gap(12), s.Align(s.Baseline), s.Justify(s.SpaceBetween)).Children(func() {
			metaText(app, name, mutedTone).Style(s.SingleLine(true))
			metaText(app, tr("mods.manage.exNote"), mutedTone).Style(s.NoShrink(true))
		})
		ui.Box().Style(s.Width(s.Fill), s.Gap(8), s.Columns(func() s.TrackList {
			if board.Size().Get().Width >= 416 {
				return s.Repeat(3, s.Fr(1))
			}
			return s.Tracks(s.Fr(1))
		})).Children(func() {
			for n, card := range exampleCards[id] {
				ui.Column().Style(s.Width(s.Fill), s.MinWidth(0), s.Gap(8)).Children(func() {
					metaText(app, copyOf("Lane", n), mutedTone).Style(s.SingleLine(true))
					exampleCard(app, "mod-example:"+id+":"+strconv.Itoa(n), n, card, picked, copyOf("Card", n), copyOf("State", n))
				})
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.MinHeight(20), s.Gap(8), s.Align(s.Center)).Children(func() {
			icons.Icon("arrow-right").Style(s.Width(14), s.Height(14), s.NoShrink(true), s.TextColor(paint(app, mutedTone)))
			metaText(app, func() string {
				if n := picked.Get(); n >= 0 {
					return copyOf("Next", n)()
				}
				return i18n.T("mods.manage.exHint")
			}, mutedTone).Style(s.Grow(1), s.MinWidth(0))
		})
	})
}

func exampleCard(app *state.App, key string, n int, card boardCard, picked *ui.Signal[int], title, status func() string) {
	hovered := ui.NewSignal(false)
	on := func() bool { return picked.Get() == n }
	bareButton(key, title, nil, func() {
		if picked.Peek() == n {
			picked.Set(-1)
		} else {
			picked.Set(n)
		}
	}).OnHover(hovered.Set).Style(
		s.Direction(s.Vertical), s.Width(s.Fill), s.Grow(1), s.Gap(4), s.Padding(3), s.Radius(8), s.BorderWidth(1),
		s.Align(s.Stretch), s.Justify(s.SpaceBetween),
		s.Background(paint(app, func(p theme.Palette) s.Color {
			switch {
			case on():
				return p.Menu
			case hovered.Get():
				return p.Hover
			}
			return p.Surface
		})),
		s.BorderColor(paint(app, func(p theme.Palette) s.Color {
			if on() {
				return p.LineActive
			}
			return p.Line
		})),
	).Children(func() {
		ui.Text(title).Style(
			s.FontSize(pageScale(app).Body), s.FontWeight(s.Medium), s.LineHeight(theme.BodyLineHeight),
			s.TextColor(paint(app, inkTone)),
		)
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Baseline), s.Justify(s.SpaceBetween)).Children(func() {
			metaText(app, func() string { return card.ref }, mutedTone).Style(s.Font(theme.MonoFont), s.NoShrink(true))
			metaText(app, status, card.tone)
		})
	})
}

func installFromGithub(app *state.App, m *modsModel) {
	ui.Column().Style(s.Width(s.Fill), s.Gap(8)).Children(func() {
		pageLink(app, "mod-install-toggle", tr("mods.manage.installLabel"), nil, func() { m.folded.Set(!m.folded.Peek()) }).
			Expanded(func() bool { return !m.folded.Get() }).Style(s.AlignSelf(s.Start))
		ui.Show(func() bool { return !m.folded.Get() }, func() {
			ask := func() { m.askInstall(m.spec.Peek()) }
			ui.Column().Style(s.Width(s.Fill), s.MaxWidth(448), s.Gap(8)).Children(func() {
				ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center)).Children(func() {
					input := ui.TextInput(m.spec)
					input.Placeholder("owner/repo").Autocorrect(false).Capitalize(ui.CapitalizeNone).OnSubmit(ask)
					input.Key("mod-install-spec").Label(tr("mods.manage.installLabel")).Style(pageInputStyle(app, true))
					pageButton(app, "mod-install", tr("mods.manage.install"), pageButtonLook{
						disabled: func() bool { return strings.TrimSpace(m.spec.Get()) == "" },
					}, ask)
				})
				metaText(app, tr("mods.manage.installHint"), mutedTone)
			})
		})
	})
}

func installDialog(app *state.App, m *modsModel) {
	pageDialog(app, m.install.open, 440, func() string { return tf("mods.manage.installTitle", "spec", m.wanted.Get()) }, func() {
		metaText(app, tr("mods.manage.installBody"), mutedTone)
		if spec := m.wanted.Peek(); manifestURL(spec) != "" {
			pageLink(app, "mod-manifest", tr("mods.manage.readManifest"), nil, func() { m.ctx.OpenURL(manifestURL(spec)) }).
				Style(s.AlignSelf(s.Start))
		}
		askActions(app, m.install, "mod-install-confirm", "primary", tr("mods.manage.install"), m.runInstall)
	})
}

func removeModDialog(app *state.App, m *modsModel) {
	row := func() modRow { return m.plugin(m.removing.Get()) }
	pageDialog(app, m.remove.open, 440, func() string { return tf("mods.manage.removeTitle", "name", row().name()) }, func() {
		metaText(app, func() string {
			if row().Linked {
				return i18n.T("mods.manage.removeLinked")
			}
			return i18n.T("mods.manage.removeInstalled")
		}, mutedTone)
		askActions(app, m.remove, "mod-remove-confirm", "danger", tr("mods.manage.remove"), m.runRemove)
	})
}

func askActions(app *state.App, ask *modAsk, key, tone string, action func() string, run func()) {
	pageErrorLine(app, ask.err.Get)
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.PaddingTop(12), s.Justify(s.End)).Children(func() {
		pageButton(app, key+":cancel", tr("settings.cancel"), pageButtonLook{height: 32}, func() { ask.open.Set(false) })
		pageButton(app, key, action, pageButtonLook{tone: tone, height: 32, disabled: ask.busy.Get}, run).Busy(ask.busy)
	})
}
