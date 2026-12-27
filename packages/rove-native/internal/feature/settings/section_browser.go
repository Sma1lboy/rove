package settings

import (
	"cmp"
	"slices"
	"strconv"
	"strings"

	"github.com/egoist/mygo"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const embeddedBrowserSession = "rove-browser"

func init() {
	registerSection(sectionDef{
		id:     "browser",
		icon:   "world",
		view:   browserView,
		search: browserSearch,
	})
}

func browserSearch() []searchRow {
	return []searchRow{
		{id: "browser.import", labelKey: "settings.browser.groupSources", hintKey: "settings.browser.note", keywords: "browser cookie cookies import login session chrome arc brave edge firefox safari zen 浏览器 导入 登录态"},
		{id: "browser.clearCookies", labelKey: "settings.browser.clearLabel", hintKey: "settings.browser.clearHint", keywords: "browser cookie clear logout sign out 清除 退出登录"},
	}
}

type cookieSummary struct {
	Count   int
	Domains []string
}

type browserDataState struct {
	m       *model
	summary *ui.Signal[*cookieSummary]
	err     *ui.Signal[string]
	busy    *ui.Signal[bool]
	ask     *ui.Signal[bool]
}

func browserDataFor(m *model) *browserDataState {
	return m.stateOf("browser", func() any {
		return &browserDataState{
			m:       m,
			summary: ui.NewSignal[*cookieSummary](nil),
			err:     ui.NewSignal(""),
			busy:    ui.NewSignal(false),
			ask:     ui.NewSignal(false),
		}
	}).(*browserDataState)
}

func summarizeCookies(cookies []mygo.Cookie) *cookieSummary {
	counts := map[string]int{}
	for _, c := range cookies {
		if domain := strings.ToLower(strings.TrimLeft(c.Domain, ".")); domain != "" {
			counts[domain]++
		}
	}
	domains := make([]string, 0, len(counts))
	for domain := range counts {
		domains = append(domains, domain)
	}
	slices.SortFunc(domains, func(a, b string) int {
		return cmp.Or(cmp.Compare(counts[b], counts[a]), strings.Compare(a, b))
	})
	return &cookieSummary{Count: len(cookies), Domains: domains}
}

func (st *browserDataState) refresh() {
	go func() {
		cookies, err := mygo.NewSession(embeddedBrowserSession).Cookies.List(mygo.CookieFilter{})
		st.m.app.Post(func() {
			if err != nil {
				st.err.Set(err.Error())
				return
			}
			st.err.Set("")
			st.summary.Set(summarizeCookies(cookies))
		})
	}()
}

func (st *browserDataState) clear() {
	if st.busy.Peek() {
		return
	}
	st.busy.Set(true)
	go func() {
		jar := mygo.NewSession(embeddedBrowserSession).Cookies
		before, err := jar.List(mygo.CookieFilter{})
		if err == nil {
			err = jar.Clear()
		}
		st.m.app.Post(func() {
			st.busy.Set(false)
			switch {
			case err != nil:
				kit.Toast(st.m.ctx, "error", tfp("settings.browser.clearFailed", "error", err.Error()))
			case len(before) == 0:
				kit.Toast(st.m.ctx, "", i18n.Peek("settings.browser.clearedToastEmpty"))
			case len(before) == 1:
				kit.Toast(st.m.ctx, "", i18n.Peek("settings.browser.clearedToastOne"))
			default:
				kit.Toast(st.m.ctx, "", tfp("settings.browser.clearedToast", "count", strconv.Itoa(len(before))))
			}
			st.refresh()
		})
	}()
}

func (st *browserDataState) savedText() string {
	if st.err.Get() != "" {
		return tf("settings.browser.loadFailed", "error", st.err.Get())
	}
	sum := st.summary.Get()
	if sum == nil {
		return "…"
	}
	switch sum.Count {
	case 0:
		return i18n.T("settings.browser.savedNone")
	case 1:
		return i18n.T("settings.browser.savedCountOne")
	}
	saved := tf("settings.browser.savedCount", "count", strconv.Itoa(sum.Count), "domains", strconv.Itoa(len(sum.Domains)))
	shown := sum.Domains[:min(4, len(sum.Domains))]
	if len(shown) == 0 {
		return saved
	}
	sites := strings.Join(shown, ", ")
	if more := len(sum.Domains) - len(shown); more > 0 {
		return saved + "\n" + tf("settings.browser.savedSitesMore", "sites", sites, "more", strconv.Itoa(more))
	}
	return saved + "\n" + tf("settings.browser.savedSitesSample", "sites", sites)
}

func browserView(app *state.App, m *model) {
	st := browserDataFor(m)
	st.refresh()
	kit.Confirm(app, kit.ConfirmProps{Key: "browser-clear-cookies", Open: st.ask, Title: tr("settings.browser.clearConfirmTitle"), Body: tr("settings.browser.clearConfirmBody"), Action: tr("settings.browser.clearConfirmAction"), Danger: true, OnConfirm: st.clear})

	settingGroup(app, "settings.browser.groupSources", func() {
		settingRow(app, "browser.import", tr("settings.browser.importRowLabel"), tr("settings.browser.note"), nil)
	})
	settingGroupFoot(app, "settings.browser.groupData", tr("settings.browser.groupDataHint"),
		func() {
			settingRow(app, "browser.savedCookies", tr("settings.browser.savedLabel"), st.savedText, func() {
				ui.Show(func() bool { return st.err.Get() != "" }, func() {
					kit.Button(app, kit.ButtonProps{Key: "browser-cookies-retry", Label: tr("settings.retry"), OnClick: st.refresh})
				}, func() {})
			})
		},
		func() {
			settingRow(app, "browser.clearCookies", tr("settings.browser.clearLabel"), tr("settings.browser.clearHint"), func() {
				kit.Button(app, kit.ButtonProps{Key: "browser-clear-cookies-button", Label: func() string {
					if st.busy.Get() {
						return i18n.T("settings.browser.clearing")
					}
					return i18n.T("settings.browser.clearButton")
				}, Tone: kit.DangerQuiet, Disabled: func() bool {
					sum := st.summary.Get()
					return st.busy.Get() || (sum != nil && sum.Count == 0)
				}, OnClick: func() { st.ask.Set(true) }})
			})
		},
	)
}
