package continuechat

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/state"
)

type dialogMode uint8

const (
	modeFork dialogMode = iota + 1
	modeRunAgain
)

type codeOn struct {
	Machine string `json:"machine"`
	InPlace bool   `json:"inPlace"`
}

type rerunMachine struct {
	ID string `json:"id"`
}

type rerunBrief struct {
	Prompt  string        `json:"prompt"`
	Repo    string        `json:"repo"`
	Engine  string        `json:"engine"`
	Model   string        `json:"model"`
	Effort  string        `json:"effort"`
	BaseRef string        `json:"baseRef"`
	CodeOn  *codeOn       `json:"codeOn"`
	Machine *rerunMachine `json:"machine"`
}

type taskGetReply struct {
	Task rerunBrief `json:"task"`
}

type forkReply struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	ForkRefused    string   `json:"forkRefused"`
	PendingStartID string   `json:"pendingStartId"`
}

type spawnReply struct {
	TaskIDs        []string `json:"taskIds"`
	Machine        string   `json:"machine"`
	PendingStartID string   `json:"pendingStartId"`
}

type dialogState struct {
	open      *ui.Signal[bool]
	mode      *ui.Signal[dialogMode]
	taskID    *ui.Signal[string]
	prompt    *ui.Signal[string]
	base      *ui.Signal[string]
	attempts  *ui.Signal[int]
	busy      *ui.Signal[bool]
	loading   *ui.Signal[bool]
	err       *ui.Signal[string]
	brief     *ui.Signal[*rerunBrief]
	uncertain *ui.Signal[bool]

	request func(context.Context, string, any, any) error
	post    func(func())
}

var states sync.Map

func stateFor(app *state.App) *dialogState {
	if v, ok := states.Load(app); ok {
		return v.(*dialogState)
	}
	d := &dialogState{
		open: ui.NewSignal(false), mode: ui.NewSignal(dialogMode(0)), taskID: ui.NewSignal(""),
		prompt: ui.NewSignal(""), base: ui.NewSignal(""), attempts: ui.NewSignal(1),
		busy: ui.NewSignal(false), loading: ui.NewSignal(false), err: ui.NewSignal(""),
		brief: ui.NewSignal[*rerunBrief](nil), uncertain: ui.NewSignal(false),
	}
	actual, _ := states.LoadOrStore(app, d)
	d = actual.(*dialogState)
	if d.request == nil {
		d.request = app.Client.Request
	}
	if d.post == nil {
		d.post = app.Post
	}
	return d
}

func taskByID(app *state.App, id string) (bridge.TaskRow, bool) {
	for _, t := range app.Tasks.Peek() {
		if t.ID == id {
			return t, true
		}
	}
	return bridge.TaskRow{}, false
}

func defaultBase(task bridge.TaskRow) string {
	if strings.TrimSpace(task.Branch) != "" {
		return task.Branch
	}
	if strings.TrimSpace(task.BaseRef) != "" {
		return task.BaseRef
	}
	return "main"
}

func OpenFork(app *state.App, taskID string) {
	task, ok := taskByID(app, taskID)
	if !ok {
		return
	}
	d := stateFor(app)
	d.mode.Set(modeFork)
	d.taskID.Set(taskID)
	d.prompt.Set("")
	d.base.Set(defaultBase(task))
	d.attempts.Set(1)
	d.brief.Set(nil)
	d.busy.Set(false)
	d.loading.Set(false)
	d.uncertain.Set(false)
	d.err.Set("")
	d.open.Set(true)
}

func OpenRunAgain(app *state.App, taskID string) {
	_, ok := taskByID(app, taskID)
	if !ok {
		return
	}
	d := stateFor(app)
	d.mode.Set(modeRunAgain)
	d.taskID.Set(taskID)
	d.prompt.Set("")
	d.base.Set("")
	d.attempts.Set(1)
	d.brief.Set(nil)
	d.busy.Set(false)
	d.loading.Set(true)
	d.uncertain.Set(false)
	d.err.Set("")
	d.open.Set(true)
	go d.loadBrief(taskID)
}

func (d *dialogState) loadBrief(taskID string) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply taskGetReply
	err := d.request(ctx, "task.get", map[string]any{"taskId": taskID, "rerun": true}, &reply)
	d.post(func() {
		if d.taskID.Peek() != taskID || d.mode.Peek() != modeRunAgain {
			return
		}
		d.loading.Set(false)
		if err != nil {
			d.err.Set(fmt.Sprintf(i18n.Peek("continuechat.failed"), bridge.ErrorText(err)))
			return
		}
		brief := reply.Task
		if strings.TrimSpace(brief.Prompt) == "" {
			d.err.Set(i18n.Peek("continuechat.runAgainNoPrompt"))
			return
		}
		d.brief.Set(&brief)
		d.base.Set(brief.BaseRef)
	})
}

func (d *dialogState) waitPending(id string) (string, error) {
	for i := 0; i < 600; i++ {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		var list struct {
			Starts []struct {
				ID       string `json:"id"`
				Error    string `json:"error"`
				Progress string `json:"progress"`
			} `json:"starts"`
			Started map[string]string `json:"started"`
		}
		err := d.request(ctx, "pendingStart.list", nil, &list)
		cancel()
		if err == nil {
			if taskID := list.Started[id]; taskID != "" {
				return taskID, nil
			}
			for _, st := range list.Starts {
				if st.ID == id && st.Error != "" {
					return "", errors.New(st.Error)
				}
			}
			time.Sleep(time.Second)
			continue
		}
		if i >= 4 {
			return "", err
		}
		time.Sleep(time.Second)
	}
	return "", context.DeadlineExceeded
}

func (d *dialogState) close() {
	if d.busy.Peek() {
		return
	}
	d.open.Set(false)
}

func (d *dialogState) submitFork(app *state.App, task bridge.TaskRow) {
	if d.busy.Peek() || d.uncertain.Peek() {
		return
	}
	prompt := strings.TrimSpace(d.prompt.Peek())
	if prompt == "" {
		d.err.Set(i18n.T("continuechat.forkNeeds"))
		return
	}
	base := strings.TrimSpace(d.base.Peek())
	if base == "" {
		base = defaultBase(task)
	}
	args := map[string]any{
		"repo":       task.Repo,
		"source":     task.ID,
		"baseBranch": base,
		"prompt":     prompt,
	}
	if task.Engine != nil && task.Engine.ID != "" {
		args["engine"] = task.Engine.ID
	}
	if n := d.attempts.Peek(); n > 1 {
		args["count"] = n
	}
	if task.Branch != "" && base == task.Branch {
		args["forkFrom"] = task.ID
	}
	d.busy.Set(true)
	d.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply forkReply
		err := d.request(ctx, "tab.forkTask", args, &reply)
		if err == nil && len(reply.TaskIDs) == 0 && reply.PendingStartID != "" {
			if id, waitErr := d.waitPending(reply.PendingStartID); waitErr != nil {
				err = waitErr
			} else if id != "" {
				reply.TaskIDs = []string{id}
			}
		}
		d.post(func() {
			d.busy.Set(false)
			if err != nil {
				if bridge.Uncertain(err) {
					d.uncertain.Set(true)
					d.err.Set(i18n.Peek("newsession.uncertain"))
					return
				}
				d.err.Set(fmt.Sprintf(i18n.Peek("continuechat.failed"), bridge.ErrorText(err)))
				return
			}
			d.open.Set(false)
			if reply.ForkRefused != "" {
				if c := ui.Current(); c != nil {
					c.AddToast(ui.Toast{
						ID: "continuechat-fork-left", Type: "warning",
						Title: fmt.Sprintf(i18n.Peek("continuechat.forkLeftBehind"), reply.ForkRefused),
					})
				}
			}
			app.RefreshTasks()
			if id := firstTaskID(reply.TaskIDs); id != "" {
				app.Select(id)
			}
		})
	}()
}

func firstTaskID(ids []string) string {
	for _, id := range ids {
		if strings.TrimSpace(id) != "" {
			return id
		}
	}
	return ""
}

func (d *dialogState) submitRunAgain(app *state.App, task bridge.TaskRow) {
	if d.busy.Peek() || d.loading.Peek() || d.uncertain.Peek() {
		return
	}
	brief := d.brief.Peek()
	if brief == nil || strings.TrimSpace(brief.Prompt) == "" {
		d.err.Set(i18n.T("continuechat.runAgainNoPrompt"))
		return
	}
	args := map[string]any{
		"repo":   brief.Repo,
		"prompt": brief.Prompt,
	}
	if args["repo"] == "" {
		args["repo"] = task.Repo
	}
	engine := brief.Engine
	if engine == "" && task.Engine != nil {
		engine = task.Engine.ID
	}
	if engine != "" {
		args["engine"] = engine
		if brief.Model != "" {
			args["model"] = brief.Model
		}
		if brief.Effort != "" {
			args["effort"] = brief.Effort
		}
	}
	if brief.BaseRef != "" {
		args["baseBranch"] = brief.BaseRef
	}
	if brief.CodeOn != nil {
		args["machine"] = brief.CodeOn.Machine
		if brief.CodeOn.InPlace {
			args["noWorktree"] = true
		}
	} else if task.Machine != nil {
		args["machine"] = task.Machine.ID
		args["engineThere"] = true
		args["sentBefore"] = true
	} else if brief.Machine != nil && brief.Machine.ID != "" {
		args["machine"] = brief.Machine.ID
		args["engineThere"] = true
		args["sentBefore"] = true
	}
	d.busy.Set(true)
	d.err.Set("")
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
		defer cancel()
		var reply spawnReply
		err := d.request(ctx, "task.spawn", args, &reply)
		if err == nil && len(reply.TaskIDs) == 0 && reply.PendingStartID != "" {
			if id, waitErr := d.waitPending(reply.PendingStartID); waitErr != nil {
				err = waitErr
			} else if id != "" {
				reply.TaskIDs = []string{id}
			}
		}
		d.post(func() {
			d.busy.Set(false)
			if err != nil {
				if bridge.Uncertain(err) {
					d.uncertain.Set(true)
					d.err.Set(i18n.Peek("newsession.uncertain"))
					return
				}
				d.err.Set(fmt.Sprintf(i18n.Peek("continuechat.failed"), bridge.ErrorText(err)))
				return
			}
			d.open.Set(false)
			app.RefreshTasks()
			if id := firstTaskID(reply.TaskIDs); id != "" {
				app.Select(id)
			}
		})
	}()
}

func Dialogs(app *state.App) {
	handoffDialog(app)
	d := stateFor(app)
	ui.Dialog(d.open, func(panel ui.Element) {
		mode := d.mode.Get()
		taskID := d.taskID.Get()
		task, _ := taskByID(app, taskID)
		title := i18n.T("continuechat.forkTitle")
		if mode == modeRunAgain {
			title = i18n.T("continuechat.runAgainTitle")
		}
		panel.Key("continuechat-dialog").Label(title).Style(
			s.Width(560), s.MaxWidth(s.Percent(100)), s.Padding(20), s.Gap(14), s.Radius(12),
			s.Background(func() s.Color { return app.Palette.Get().Sidebar }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		)
		panel.OverlayShortcut(0, ui.KeyEscape, func() { d.close() })
		panel.Children(func() {
			ui.Row().Style(s.Width(s.Fill), s.Align(s.Center), s.Gap(8)).Children(func() {
				ui.Text(title).Style(
					s.FontSize(16), s.FontWeight(s.Semibold), s.Grow(1), s.SingleLine(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
				closeButton(app, func() { d.close() })
			})
			source := task.Name()
			if source == "" {
				source = taskID
			}
			if mode == modeRunAgain {
				ui.Text(fmt.Sprintf(i18n.T("continuechat.runAgainSource"), source)).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(i18n.T("continuechat.runAgainHint")).Style(
					s.FontSize(12), s.LineHeight(1.4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				runAgainBody(app, d, task)
			} else {
				ui.Text(fmt.Sprintf(i18n.T("continuechat.forkSource"), source)).Style(
					s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
				ui.Text(i18n.T("continuechat.forkHint")).Style(
					s.FontSize(12), s.LineHeight(1.4), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
				)
				forkBody(app, d, task)
			}
			ui.Show(func() bool { return d.err.Get() != "" }, func() {
				ui.Text(func() string { return d.err.Get() }).Key("continuechat-error").Style(
					s.FontSize(12), s.LineHeight(1.4), s.Wrap(true),
					s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}, func() {})
			ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.Center), s.Justify(s.End)).Children(func() {
				ui.Button(func() string { return i18n.T("continuechat.cancel") }).Key("continuechat-cancel").
					Tooltip(func() string { return i18n.T("continuechat.cancel") }).
					OnClick(func() { d.close() }).
					Style(
						s.Height(30), s.Padding(0, 12), s.Radius(8),
						s.FontSize(13), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					)
				submitLabel := i18n.T("continuechat.forkSend")
				if mode == modeRunAgain {
					submitLabel = i18n.T("continuechat.runAgainSend")
				}
				disabled := func() bool {
					if d.busy.Get() || d.loading.Get() || d.uncertain.Get() {
						return true
					}
					if mode == modeRunAgain {
						b := d.brief.Get()
						return b == nil || strings.TrimSpace(b.Prompt) == ""
					}
					return strings.TrimSpace(d.prompt.Get()) == ""
				}
				ui.Button(func() string {
					if d.busy.Get() {
						return i18n.T("continuechat.sending")
					}
					return submitLabel
				}).Key("continuechat-submit").Label(func() string { return submitLabel }).Tooltip(func() string { return submitLabel }).
					Disabled(disabled).
					OnClick(func() {
						if mode == modeRunAgain {
							d.submitRunAgain(app, task)
						} else {
							d.submitFork(app, task)
						}
					}).
					Style(
						s.Height(30), s.Padding(0, 14), s.Radius(8),
						s.FontSize(13), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Paper }),
						s.Background(func() s.Color { return app.Palette.Get().Accent }),
					)
			})
		})
	})
}

func closeButton(app *state.App, onClick func()) ui.Element {
	hovered := ui.NewSignal(false)
	return ui.Box().Style(
		s.Width(28), s.Height(28), s.Radius(999),
		s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer),
		s.Background(func() s.Color {
			if hovered.Get() {
				return app.Palette.Get().Hover
			}
			return s.Transparent
		}),
	).OnHover(hovered.Set).OnClick(onClick).
		Key("continuechat-close").Role(ui.RoleButton).Label(func() string { return i18n.T("continuechat.close") }).
		Tooltip(func() string { return i18n.T("continuechat.close") }).Children(func() {
		icons.Icon("close").Style(
			s.Width(15), s.Height(15),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	})
}

func forkBody(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Align(s.End)).Children(func() {
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(4)).Children(func() {
			ui.Text(i18n.T("continuechat.forkBase")).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.TextInput(d.base).Key("continuechat-base").
				Placeholder(func() string { return "main" }).
				Label(func() string { return i18n.T("continuechat.forkBase") }).
				Style(
					s.Width(s.Fill), s.Height(32), s.Padding(0, 10), s.Radius(8),
					s.FontSize(13),
					s.Background(func() s.Color { return app.Palette.Get().Paper }),
					s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
		})
		ui.Column().Style(s.Gap(4)).Children(func() {
			ui.Text(i18n.T("continuechat.forkAttempts")).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
			ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
				for i := 1; i <= 5; i++ {
					n := i
					ui.Button(fmt.Sprintf("%d", n)).
						Key(fmt.Sprintf("continuechat-attempt:%d", n)).
						Label(fmt.Sprintf("%s %d", i18n.T("continuechat.forkAttempts"), n)).
						OnClick(func() { d.attempts.Set(n) }).
						Style(
							s.Width(28), s.Height(32), s.Padding(0), s.Radius(8),
							s.FontSize(12), s.FontWeight(s.Medium),
							s.Background(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Paper
							}),
							s.TextColor(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Paper
								}
								return app.Palette.Get().Muted
							}),
							s.BorderWidth(1),
							s.BorderColor(func() s.Color {
								if d.attempts.Get() == n {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Line
							}),
						)
				}
			})
		})
	})
	if task.Engine != nil && task.Engine.Name != "" {
		ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.engine"), task.Engine.Name)).Style(
			s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
	}
	promptCard(app, d)
}

func promptCard(app *state.App, d *dialogState) {
	ui.Column().Style(
		s.Width(s.Fill), s.Gap(6), s.Padding(10, 12), s.Radius(10),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		ta := ui.TextAreaBase(d.prompt)
		ta.Lines(3, 9).
			Placeholder(func() string { return i18n.T("continuechat.forkPrompt") }).
			OnChange(func() {
				if d.err.Peek() != "" {
					d.err.Set("")
				}
			}).
			Style(
				s.Width(s.Fill), s.Padding(0),
				s.FontSize(13), s.LineHeight(1.45),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				s.PlaceholderColor(func() s.Color { return app.Palette.Get().Muted }),
				s.Background(s.Transparent), s.BorderWidth(0), s.Radius(0),
			).
			Key("continuechat-prompt").
			Label(func() string { return i18n.T("continuechat.forkPrompt") }).
			Focus()
	})
}

func runAgainBody(app *state.App, d *dialogState, task bridge.TaskRow) {
	ui.Show(func() bool { return d.loading.Get() }, func() {
		ui.Row().Style(s.Width(s.Fill), s.Padding(10, 12), s.Gap(8), s.Align(s.Center)).Children(func() {
			ui.Spinner().Style(s.Width(14), s.Height(14))
			ui.Text(i18n.T("continuechat.runAgainLoading")).Key("continuechat-loading").Style(
				s.FontSize(13), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		})
	}, func() {
		brief := d.brief.Get()
		if brief == nil {
			return
		}
		ui.ScrollView().Style(
			s.Width(s.Fill), s.Height(140), s.Padding(10, 12), s.Radius(10),
			s.Background(func() s.Color { return app.Palette.Get().Inset }),
			s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		).Children(func() {
			ui.Text(brief.Prompt).Key("continuechat-prompt-text").Selectable().Style(
				s.FontSize(13), s.LineHeight(1.5), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		if brief.BaseRef != "" {
			ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.forkBase"), brief.BaseRef)).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
		engineName := brief.Engine
		if task.Engine != nil && task.Engine.Name != "" {
			if engineName == "" || engineName == task.Engine.ID {
				engineName = task.Engine.Name
			}
		}
		if engineName != "" {
			ui.Text(fmt.Sprintf("%s: %s", i18n.T("continuechat.engine"), engineName)).Style(
				s.FontSize(12), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
			)
		}
	})
}
