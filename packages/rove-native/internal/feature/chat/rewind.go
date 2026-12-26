package chat

import (
	"context"
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

type rewindPart struct {
	Available bool   `json:"available"`
	Reason    string `json:"reason"`
}

type rewindFile struct {
	Path    string `json:"path"`
	Change  string `json:"change"`
	Owner   string `json:"owner"`
	Reverts bool   `json:"reverts"`
	Staged  bool   `json:"staged"`
	Added   *int   `json:"added"`
	Removed *int   `json:"removed"`
}

type rewindLarge struct {
	Count int      `json:"count"`
	Names []string `json:"names"`
}

type rewindFiles struct {
	Available bool         `json:"available"`
	Reason    string       `json:"reason"`
	Token     string       `json:"token"`
	Commits   int          `json:"commits"`
	Pushed    int          `json:"pushed"`
	List      []rewindFile `json:"list"`
	Old       bool         `json:"old"`
	Large     *rewindLarge `json:"large"`
	Repos     []string     `json:"repos"`
	Cut       *int         `json:"cut"`
	Aside     []string     `json:"aside"`
}

type rewindPreview struct {
	Running      bool        `json:"running"`
	Commands     bool        `json:"commands"`
	Conversation rewindPart  `json:"conversation"`
	Files        rewindFiles `json:"files"`
}

type rewindSetAside struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type rewindReply struct {
	Text   string           `json:"text"`
	Files  []rewindFile     `json:"files"`
	Queued []rewindSetAside `json:"queued"`
	Aside  []string         `json:"aside"`
}

type rewindState struct {
	open    *ui.Signal[bool]
	quote   *ui.Signal[string]
	message *ui.Signal[string]
	loading *ui.Signal[bool]
	busy    *ui.Signal[bool]
	failed  *ui.Signal[string]
	err     *ui.Signal[string]
	preview *ui.Signal[*rewindPreview]
	part    *ui.Signal[string]
	hand    *ui.Signal[bool]
	seq     int
}

func newRewindState() *rewindState {
	return &rewindState{
		open:    ui.NewSignal(false),
		quote:   ui.NewSignal(""),
		message: ui.NewSignal(""),
		loading: ui.NewSignal(false),
		busy:    ui.NewSignal(false),
		failed:  ui.NewSignal(""),
		err:     ui.NewSignal(""),
		preview: ui.NewSignal[*rewindPreview](nil),
		part:    ui.NewSignal("both"),
		hand:    ui.NewSignal(false),
	}
}

func rewindErrorText(err error) string {
	code := ""
	if api, ok := err.(*bridge.APIError); ok {
		code = api.Code
	}
	switch code {
	case "MESSAGE_NOT_FOUND":
		return i18n.Peek("chat.rewind.noPlace")
	case "ENGINE_STILL_RUNNING":
		return i18n.Peek("chat.rewind.notStopped")
	case "PLAN_CHANGED":
		return i18n.Peek("chat.rewind.changed")
	case "CHECKPOINT_UNREACHABLE":
		return i18n.Peek("chat.rewind.unreachable")
	case "NOTHING_CHANGED":
		return i18n.Peek("chat.rewind.nothing")
	}
	return errorText(err)
}

func rewindWhy(reason string) string {
	switch reason {
	case "ENGINE_UNSUPPORTED":
		return i18n.Peek("chat.rewind.engineCannot")
	case "EARLIER_ENGINE":
		return i18n.Peek("chat.rewind.earlierEngine")
	case "NO_CHECKPOINT":
		return i18n.Peek("chat.rewind.noSnapshot")
	case "CHECKPOINT_UNREACHABLE":
		return i18n.Peek("chat.rewind.unreachable")
	}
	return i18n.Peek("chat.rewind.filesCannot")
}

func (m *Model) OpenRewind(e *Entry) {
	if e == nil || e.Ref == "" || m.Rewind.busy.Peek() {
		return
	}
	s := m.current()
	if s == nil {
		return
	}
	st := m.Rewind
	st.message.Set(e.Ref)
	quote := firstLine(strings.TrimSpace(e.Text.Peek()))
	if r := []rune(quote); len(r) > 120 {
		quote = string(r[:119]) + "…"
	}
	st.quote.Set(quote)
	st.part.Set("both")
	st.hand.Set(false)
	st.err.Set("")
	st.failed.Set("")
	st.preview.Set(nil)
	st.open.Set(true)
	m.loadRewind()
}

func (m *Model) loadRewind() {
	st := m.Rewind
	s := m.current()
	if s == nil {
		return
	}
	st.seq++
	seq := st.seq
	st.loading.Set(true)
	st.failed.Set("")
	st.preview.Set(nil)
	taskID, tabID, message := m.taskID, s.tabID, st.message.Peek()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var preview rewindPreview
		err := m.do(ctx, "chat.rewindPreview", map[string]any{"taskId": taskID, "tabId": tabID, "message": message}, &preview)
		m.dispatch(func() {
			if st.seq != seq || !st.open.Peek() {
				return
			}
			st.loading.Set(false)
			if err != nil {
				st.failed.Set(rewindErrorText(err))
				return
			}
			st.preview.Set(&preview)
		})
	}()
}

func rewindChoices(p *rewindPreview) []string {
	if p == nil {
		return nil
	}
	files := false
	if p.Files.Available {
		for _, f := range p.Files.List {
			if f.Reverts || f.Owner == "hand" {
				files = true
				break
			}
		}
	}
	var out []string
	if p.Conversation.Available && files {
		out = append(out, "both", "files", "conversation")
	} else if p.Conversation.Available {
		out = append(out, "conversation")
	} else if files {
		out = append(out, "files")
	}
	return out
}

func containsString(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

func (m *Model) submitRewind() {
	st := m.Rewind
	if st.busy.Peek() {
		return
	}
	p := st.preview.Peek()
	s := m.current()
	if p == nil || s == nil {
		return
	}
	choices := rewindChoices(p)
	if len(choices) == 0 {
		return
	}
	part := st.part.Peek()
	if !containsString(choices, part) {
		part = choices[0]
	}
	files := p.Files.Available && part != "conversation"
	idle := !files
	if files {
		for _, f := range p.Files.List {
			if f.Reverts || (st.hand.Peek() && f.Owner == "hand") {
				idle = false
				break
			}
		}
	}
	if part == "conversation" {
		idle = false
	}
	if idle {
		return
	}
	args := map[string]any{"taskId": m.taskID, "tabId": s.tabID, "message": st.message.Peek()}
	if part != "both" {
		args["only"] = part
	}
	if files {
		args["expect"] = p.Files.Token
		if st.hand.Peek() {
			args["includeHand"] = true
		}
	}
	st.busy.Set(true)
	st.err.Set("")
	taskID := m.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply rewindReply
		err := m.do(ctx, "chat.rewind", args, &reply)
		m.dispatch(func() {
			st.busy.Set(false)
			if err != nil {
				st.err.Set(rewindErrorText(err))
				if api, ok := err.(*bridge.APIError); ok && api.Code == "PLAN_CHANGED" {
					m.loadRewind()
				}
				return
			}
			m.backInComposer(reply, part != "files")
			st.open.Set(false)
			m.chatToast(i18n.Peek("chat.rewind.done"), "info")
			m.Retry()
			_ = taskID
		})
	}()
}

func (m *Model) backInComposer(reply rewindReply, withMessage bool) {
	var texts []string
	if withMessage && strings.TrimSpace(reply.Text) != "" {
		texts = append(texts, reply.Text)
	}
	for _, q := range reply.Queued {
		if strings.TrimSpace(q.Text) != "" {
			texts = append(texts, q.Text)
		}
	}
	if len(texts) == 0 {
		return
	}
	cur := strings.TrimSpace(m.Draft.Peek())
	if cur != "" {
		texts = append(texts, cur)
	}
	m.SetDraft(strings.Join(texts, "\n\n"))
	if st := m.current(); st != nil {
		taskID := st.id
		for _, q := range reply.Queued {
			id := q.ID
			go func() {
				ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
				defer cancel()
				_ = m.do(ctx, "queue.cancel", map[string]any{"id": id, "taskId": taskID}, nil)
			}()
		}
	}
}

func (m *Model) rewindDialog(app *state.App) {
	st := m.Rewind
	ui.Dialog(st.open, func(panel ui.Element) {
		panel.Key("rewind-dialog").Label(func() string { return i18n.T("chat.rewind.title") }).Style(
			s.Width(620), s.MaxWidth(s.Percent(94)), s.MaxHeight(s.Percent(88)),
			s.Padding(20), s.Gap(12), s.Radius(12), s.Overflow(s.Clip),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() {
			if !st.busy.Peek() {
				st.open.Set(false)
			}
		})
		panel.Children(func() {
			ui.Text(i18n.T("chat.rewind.title")).Style(
				s.FontSize(16), s.FontWeight(s.Semibold), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Text(func() string { return st.quote.Get() }).Style(
				s.FontSize(bodySize(app)), s.LineHeight(1.4), s.Wrap(true),
				s.PaddingLeft(8), s.BorderWidth(0, 0, 0, 2),
				s.BorderColor(func() s.Color { return app.Palette.Get().LineActive }),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Show(func() bool { return st.loading.Get() }, func() {
				ui.Row().Style(s.Width(s.Fill), s.Padding(16), s.Gap(8), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
					ui.Spinner()
					ui.Text(i18n.T("chat.rewind.loading")).Style(
						s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}, func() {
				ui.Show(func() bool { return st.failed.Get() != "" }, func() {
					ui.Column().Style(s.Gap(8)).Children(func() {
						ui.Text(func() string { return st.failed.Get() }).Style(
							s.FontSize(bodySize(app)), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Error }),
						)
						ui.Button(i18n.T("chat.retry")).Key("rewind-retry").
							OnClick(func() { m.loadRewind() }).
							Style(s.Height(28), s.Padding(0, 12), s.Radius(8))
					})
				}, func() {
					p := st.preview.Get()
					if p == nil {
						return
					}
					choices := rewindChoices(p)
					part := st.part.Get()
					if !containsString(choices, part) && len(choices) > 0 {
						part = choices[0]
					}
					files := p.Files.Available && part != "conversation"
					idle := !files && part != "conversation"
					if files {
						idle = true
						for _, f := range p.Files.List {
							if f.Reverts || (st.hand.Get() && f.Owner == "hand") {
								idle = false
								break
							}
						}
					}
					ui.ScrollView().Style(s.Width(s.Fill), s.MaxHeight(360)).Children(func() {
						ui.Column().Style(s.Width(s.Fill), s.Gap(10)).Children(func() {
							if len(choices) > 1 {
								ui.Column().Style(s.Gap(4)).Children(func() {
									ui.Text(i18n.T("chat.rewind.what")).Style(
										s.FontSize(metaSize(app)), s.FontWeight(s.Medium),
										s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
									)
									ui.Row().Style(s.Gap(6), s.Align(s.Center)).Children(func() {
										for _, choice := range choices {
											c := choice
											ui.Button(func() string { return i18n.T("chat.rewind." + c) }).
												Key("rewind-part:"+c).
												Label(func() string { return i18n.T("chat.rewind." + c) }).
												OnClick(func() { st.part.Set(c) }).
												Style(
													s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(12),
													s.Background(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Accent
														}
														return app.Palette.Get().Paper
													}),
													s.TextColor(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Paper
														}
														return app.Palette.Get().Muted
													}),
													s.BorderWidth(1),
													s.BorderColor(func() s.Color {
														if st.part.Get() == c {
															return app.Palette.Get().Accent
														}
														return app.Palette.Get().Line
													}),
												)
										}
									})
								})
							}
							if !p.Conversation.Available {
								rewindNote(app, rewindWhy(p.Conversation.Reason), "warning")
							}
							if !p.Files.Available {
								rewindNote(app, rewindWhy(p.Files.Reason), "warning")
							}
							if p.Files.Available && !containsString(choices, "files") {
								rewindNote(app, i18n.T("chat.rewind.noFiles"), "muted")
							}
							if files {
								rewindFilePlan(app, st, p.Files)
							}
							if p.Running {
								rewindNote(app, i18n.T("chat.rewind.stops"), "muted")
							}
							if p.Commands && (p.Running || part != "files") {
								rewindNote(app, i18n.T("chat.rewind.stopsCommands"), "muted")
							}
							rewindNote(app, i18n.T("chat.rewind.outside"), "subtle")
						})
					})
					ui.Show(func() bool { return st.err.Get() != "" }, func() {
						ui.Text(func() string { return st.err.Get() }).Key("rewind-error").Style(
							s.FontSize(bodySize(app)), s.Wrap(true),
							s.TextColor(func() s.Color { return app.Palette.Get().Error }),
						)
					}, func() {})
					ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Justify(s.End), s.Align(s.Center)).Children(func() {
						ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("rewind-cancel").
							Disabled(func() bool { return st.busy.Get() }).
							OnClick(func() { st.open.Set(false) }).
							Style(
								s.Height(30), s.Padding(0, 12), s.Radius(8), s.FontSize(13),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
								s.Background(func() s.Color { return app.Palette.Get().Paper }),
								s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
							)
						ui.Button(func() string {
							if st.busy.Get() {
								return i18n.T("chat.rewind.going")
							}
							return i18n.T("chat.rewind.act")
						}).Key("rewind-submit").
							Disabled(func() bool { return st.busy.Get() || idle || len(choices) == 0 }).
							OnClick(func() { m.submitRewind() }).
							Style(
								s.Height(30), s.Padding(0, 14), s.Radius(8), s.FontSize(13), s.FontWeight(s.Medium),
								s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
								s.Background(func() s.Color { return app.Palette.Get().Accent }),
							)
					})
				})
			})
		})
	})
}

func rewindNote(app *state.App, text, tone string) {
	ui.Text(text).Style(
		s.FontSize(metaSize(app)), s.LineHeight(1.45), s.Wrap(true),
		s.TextColor(func() s.Color {
			p := app.Palette.Get()
			switch tone {
			case "warning":
				return p.Warning
			case "muted":
				return p.Muted
			case "subtle":
				return p.Subtle
			}
			return p.Ink
		}),
	)
}

func rewindFilePlan(app *state.App, st *rewindState, files rewindFiles) {
	groups := map[string][]rewindFile{}
	for _, f := range files.List {
		groups[f.Owner] = append(groups[f.Owner], f)
	}
	section := func(owner, title string, tone string) {
		list := groups[owner]
		if len(list) == 0 {
			return
		}
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind."+title), len(list)), tone)
		for _, f := range list {
			line := f.Path
			if f.Change == "added" {
				line += " · " + i18n.T("chat.rewind.wasAdded")
			} else if f.Change == "deleted" {
				line += " · " + i18n.T("chat.rewind.wasDeleted")
			}
			if f.Added != nil {
				line += fmt.Sprintf(" +%d", *f.Added)
			}
			if f.Removed != nil {
				line += fmt.Sprintf(" −%d", *f.Removed)
			}
			ui.Text(line).Style(
				s.Font("monospace"), s.FontSize(metaSize(app)), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	}
	section("mine", "goBack", "muted")
	if len(groups["mine"]) > 0 {
		rewindNote(app, i18n.T("chat.rewind.whileWorking"), "subtle")
	}
	section("mixed", "mixed", "warning")
	if len(groups["hand"]) > 0 {
		ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Box().Role(ui.RoleCheckBox).Focusable().
				Checked(func() bool { return st.hand.Get() }).
				Label(func() string { return fmt.Sprintf(i18n.T("chat.rewind.hand"), len(groups["hand"])) }).
				OnClick(func() { st.hand.Set(!st.hand.Get()) }).
				Style(
					s.Width(16), s.Height(16), s.Radius(3), s.BorderWidth(1), s.Cursor(s.CursorPointer),
					s.Align(s.Center), s.Justify(s.Center),
					s.Background(func() s.Color {
						if st.hand.Get() {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Inset
					}),
					s.BorderColor(func() s.Color {
						if st.hand.Get() {
							return app.Palette.Get().Accent
						}
						return app.Palette.Get().Line
					}),
				).Children(func() {
				ui.Show(func() bool { return st.hand.Get() }, func() {
					ui.Text("✓").Style(
						s.FontSize(11), s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
					)
				}, func() {})
			})
			ui.Text(fmt.Sprintf(i18n.T("chat.rewind.hand"), len(groups["hand"]))).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		rewindNote(app, i18n.T("chat.rewind.handKept"), "subtle")
		section("hand", "hand", "ink")
	}
	section("missing", "missing", "muted")
	section("kept", "kept", "subtle")
	for _, f := range files.List {
		if f.Staged {
			rewindNote(app, i18n.T("chat.rewind.staged"), "warning")
			break
		}
	}
	if files.Old {
		rewindNote(app, i18n.T("chat.rewind.old"), "warning")
	}
	if files.Large != nil && files.Large.Count > 0 {
		names := strings.Join(files.Large.Names, ", ")
		if files.Large.Count > len(files.Large.Names) {
			names = fmt.Sprintf(i18n.T("chat.rewind.andMore"), names, files.Large.Count-len(files.Large.Names))
		}
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.large"), names), "muted")
	}
	if len(files.Repos) > 0 {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.repos"), strings.Join(files.Repos, ", ")), "muted")
	}
	if files.Cut != nil {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.cut"), *files.Cut), "warning")
	}
	if len(files.Aside) > 0 {
		rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.aside"), len(files.Aside)), "muted")
		ui.Text(strings.Join(files.Aside, "\n")).Style(
			s.Font("monospace"), s.FontSize(metaSize(app)), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	if files.Commits > 0 {
		if files.Pushed > 0 {
			rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.commitsPushed"), files.Commits, files.Pushed), "muted")
		} else {
			rewindNote(app, fmt.Sprintf(i18n.T("chat.rewind.commits"), files.Commits), "muted")
		}
	}
}
