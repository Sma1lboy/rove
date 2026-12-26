package terminal

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/feature/terminal/tabdata"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

const noExitCode = -1 << 31

// What the pane says about an ended, failed or limited session; rove-web terminal/term-notice.tsx.

func noticeColumn(app *state.App) ui.Element {
	return ui.Column().Style(
		s.Padding(8, 12), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Menu }),
		s.Gap(8), s.MaxWidth(s.Percent(100)),
	)
}

type noticeState struct {
	notice   Notice
	lost     bool // the engine in a still-open tab is gone
	limited  bool
	failure  StartFailure
	exitCode int
}

func (p *pane) noticeState() noticeState {
	st := noticeState{notice: p.Notice.Get(), exitCode: p.ExitCode.Get()}
	none := st.notice.Kind == NoticeNone
	st.lost = none && p.EngineExited.Get()
	since := p.RateLimited.Get()
	st.limited = none && !st.lost && since > 0 && p.RateDismiss.Get() != since
	if f := p.Failure.Get(); f != nil && (st.lost || st.reopenable() && f.Cause == "stopped") {
		st.failure = *f
	}
	return st
}

func (st noticeState) reopenable() bool {
	switch st.notice.Kind {
	case NoticeNotLive, NoticeRestored, NoticeExited, NoticeExitedNoCode:
		return true
	}
	return false
}

func (p *pane) hasComposer() bool {
	return p.TabKind.Get() == "engine" && (p.leaf == "" || p.leaf == "leaf-1")
}

func (p *pane) statusNotice(app *state.App) {
	ui.DynamicOn(p.noticeState, func(st noticeState) {
		if st.notice.Kind == NoticeNone && !st.lost && !st.limited {
			return
		}
		if p.Term.Peek() == nil && p.Phase.Peek() == PhaseError {
			return
		}
		if _, interrupted := p.interruptedRow(); interrupted && p.hasComposer() && !st.notice.Error {
			return
		}
		if st.failure.Cause != "" {
			noticeColumn(app).Children(func() { p.failureCard(app, &st.failure) })
			return
		}
		text := func() string {
			switch {
			case st.lost && st.exitCode != noExitCode:
				return fmt.Sprintf(i18n.T("terminal.engineExitedCode"), st.exitCode)
			case st.lost:
				return i18n.T("terminal.engineExited")
			case st.limited:
				for _, row := range p.app.Payload.Get().Attention {
					if row.TaskID == p.taskID && row.State == "rate_limited" && row.ResumeAt > 0 {
						return fmt.Sprintf(i18n.T("terminal.usageLimitUntil"), time.UnixMilli(int64(row.ResumeAt)).Format("15:04"))
					}
				}
				return i18n.T("terminal.usageLimit")
			}
			return noticeText(st.notice)
		}
		gone := st.lost || st.notice.Kind == NoticeExited || st.notice.Kind == NoticeExitedNoCode
		noticeBar(app, text, st.notice.Error, func() {
			if p.leaf == "" && (st.lost || st.reopenable()) {
				linkButton(app, func() string {
					switch {
					case p.Reopening.Get():
						return i18n.T("terminal.reopening")
					case st.lost:
						return i18n.T("terminal.retry")
					}
					return i18n.T("terminal.reopen")
				}, "terminal-reopen", p.Reopen)
			}
			if st.notice.Retry && !st.reopenable() {
				linkButton(app, func() string { return i18n.T("terminal.retry") }, "terminal-retry", p.Retry)
			}
			if st.limited {
				p.handoffLink(app)
				linkButton(app, func() string {
					if p.Resuming.Get() {
						return i18n.T("terminal.resumingQuota")
					}
					return i18n.T("terminal.resumeQuota")
				}, "terminal-resume-quota", p.resumeQuota)
				linkButton(app, func() string { return i18n.T("terminal.dismiss") }, "terminal-dismiss-limit", func() {
					p.RateDismiss.Set(p.RateLimited.Peek())
				})
			}
			if gone {
				linkButton(app, func() string { return i18n.T("terminal.engineSettings") }, "terminal-engine-settings", p.openEngineSettings)
				linkButton(app, func() string { return i18n.T("terminal.newSession") }, "terminal-new-session", func() {
					feature.OpenNewSessionFor(p.app, p.taskID)
				})
				p.handoffLink(app)
			}
		})
	})
}

func (p *pane) handoffLink(app *state.App) {
	linkButton(app, func() string { return i18n.T("terminal.continueEngine") }, "terminal-handoff", p.handoff)
}

func (p *pane) handoff() {
	p.m.mu.Lock()
	fn := p.m.handoffFn
	p.m.mu.Unlock()
	if fn != nil {
		fn(p.taskID, p.tabID)
	}
}

// SetHandoffHandler opens the "continue in another engine" dialog.
func SetHandoffHandler(app *state.App, fn func(taskID, tabID string)) {
	m := managerFor(app)
	m.mu.Lock()
	m.handoffFn = fn
	m.mu.Unlock()
}

func (p *pane) openEngineSettings() {
	p.app.PageArg.Set("engines")
	p.app.Page.Set("settings")
}

func failureLine(f *StartFailure) string {
	engine := f.Engine
	if engine == "" {
		engine = i18n.T("terminal.tabEngine")
	}
	switch f.Cause {
	case "notInstalled", "signIn", "outdated", "usageLimit", "badCommand", "stopped":
		return fmt.Sprintf(i18n.T("terminal.engineFailure."+f.Cause), engine)
	}
	if f.Cause == "unknown" && f.Output == "" {
		return fmt.Sprintf(i18n.T("terminal.engineFailure.silent"), engine)
	}
	return fmt.Sprintf(i18n.T("terminal.engineFailure.unknown"), engine)
}

var fixLabels = map[string]string{
	"notInstalled": "terminal.install",
	"signIn":       "terminal.login",
	"outdated":     "terminal.update",
}

func (p *pane) remote() bool {
	for _, t := range p.app.Tasks.Get() {
		if t.ID == p.taskID {
			return t.Machine != nil
		}
	}
	return false
}

// failureCard is rove-web terminal/failure/engine-failure.tsx.
func (p *pane) failureCard(app *state.App, f *StartFailure) {
	ui.Column().Style(s.Gap(8), s.MinWidth(0), s.MaxWidth(520)).Children(func() {
		ui.Text(func() string { return failureLine(f) }).Style(
			s.FontSize(typeScale(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
		)
		if f.Output != "" {
			ui.ScrollView().Style(s.MaxHeight(96), s.Width(s.Fill)).Children(func() {
				ui.Text(f.Output).Selectable().Style(
					s.Font("monospace"), s.FontSize(typeScale(app).Meta), s.LineHeight(1.35),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
				)
			})
		}
		ui.Row().Style(s.Gap(8), s.Align(s.Center), s.Wrap(true)).Children(func() {
			button := func(primary bool, label func() string, key string, onClick func()) ui.Element {
				var b ui.Element
				if primary {
					b = ui.PrimaryButton(label)
				} else {
					b = ui.Button(label)
				}
				return b.Key(key).OnClick(onClick).Style(s.FontSize(typeScale(app).Meta), s.Height(26), s.Padding(0, 10), s.Radius(999))
			}
			key, fixable := fixLabels[f.Cause]
			fixes := fixable && f.Fix != "" && !p.remote()
			if fixes {
				button(true, func() string { return i18n.T(key) }, "terminal-failure-fix", func() { p.runInShell(f.Fix) }).
					Tooltip(func() string { return f.Fix })
			}
			if f.Cause == "badCommand" {
				button(true, func() string { return i18n.T("terminal.editCommand") }, "terminal-failure-command", p.openEngineSettings)
			}
			if p.leaf == "" {
				button(f.Cause == "unknown" || f.Cause == "stopped", func() string {
					switch {
					case p.Reopening.Get():
						return i18n.T("terminal.retrying")
					case f.Cause == "stopped":
						return i18n.T("terminal.resume")
					}
					return i18n.T("terminal.retry")
				}, "terminal-failure-retry", p.Reopen).Disabled(p.Reopening.Get)
			}
			button(f.Cause == "usageLimit", func() string { return i18n.T("terminal.continueEngine") }, "terminal-failure-handoff", p.handoff)
			if f.Cause != "badCommand" && f.Cause != "stopped" && !fixes {
				button(false, func() string { return i18n.T("terminal.engineSettings") }, "terminal-failure-settings", p.openEngineSettings)
			}
		})
	})
}

// runInShell types the fix into a new scratch shell, where the person watches it run.
func (p *pane) runInShell(command string) {
	line := strings.TrimSpace(command)
	if strings.ContainsAny(line, "\r\n") {
		p.failNotice(i18n.Peek("terminal.oneLine"))
		return
	}
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		var scratch struct {
			TaskID string `json:"taskId"`
		}
		err := p.m.do(ctx, "task.openScratch", map[string]any{}, &scratch)
		if err == nil && scratch.TaskID == "" {
			err = errors.New("task.openScratch")
		}
		if err == nil {
			err = p.m.do(ctx, "tab.new", map[string]any{"taskId": scratch.TaskID, "kind": "shell", "own": true, "type": line}, nil)
		}
		p.m.dispatch(func() {
			if err != nil {
				p.failNotice(tabdata.ErrorText(err))
				return
			}
			p.app.Select(scratch.TaskID)
		})
	}()
}
