package terminal

import (
	"context"
	"fmt"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

func fenceQuote(selection string) string {
	lines := strings.Split(selection, "\n")
	for i := range lines {
		lines[i] = strings.TrimRight(lines[i], " \t\r")
	}
	for len(lines) > 0 && lines[0] == "" {
		lines = lines[1:]
	}
	for len(lines) > 0 && lines[len(lines)-1] == "" {
		lines = lines[:len(lines)-1]
	}
	if len(lines) == 0 {
		return ""
	}
	body := strings.Join(lines, "\n")
	longest := 0
	for i := 0; i < len(body); {
		if body[i] != '`' {
			i++
			continue
		}
		j := i
		for j < len(body) && body[j] == '`' {
			j++
		}
		if j-i > longest {
			longest = j - i
		}
		i = j
	}
	n := max(3, longest+1)
	fence := strings.Repeat("`", n)
	return fence + "\n" + body + "\n" + fence + "\n"
}

func (p *pane) quoteSelection() {
	term := p.Term.Peek()
	if term == nil {
		return
	}
	quote := fenceQuote(term.Selection().Text)
	if quote == "" {
		return
	}
	p.m.quoteEvent(p, quote)
	term.ClearSelection()
	p.QuoteSelected.Set(false)
}

func (p *pane) quoteOverlay(app *state.App) {
	ui.Show(func() bool {
		leaf := p.leaf
		return p.QuoteSelected.Get() && p.TabKind.Get() == "engine" && p.Term.Get() != nil && (leaf == "" || leaf == "leaf-1")
	}, func() {
		sz := kit.Type(app)
		ui.Button(func() string { return i18n.T("terminal.quoteAction") }).
			Key("terminal-quote").
			Label(func() string { return i18n.T("terminal.quoteTitle") }).
			Tooltip(func() string { return i18n.T("terminal.quoteTitle") }).
			OnClick(p.quoteSelection).
			Style(
				s.Position(s.Absolute), s.Top(10), s.Right(10), s.ZIndex(4),
				s.Padding(5, 10), s.Radius(8), s.BorderWidth(1),
				s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
				s.Background(func() s.Color { return app.Palette.Get().Menu }),
				s.FontSize(sz.Meta), s.FontWeight(s.Medium),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
	}, func() {})
}

func failureLine(f *StartFailure) string {
	if f == nil {
		return ""
	}
	engine := f.Engine
	if engine == "" {
		engine = i18n.Peek("terminal.tabEngine")
	}
	key := "terminal.engineFailure." + f.Cause
	switch f.Cause {
	case "notInstalled", "signIn", "outdated", "usageLimit", "badCommand", "stopped":
		return fmt.Sprintf(i18n.T(key), engine)
	case "unknown":
		if f.Output != "" {
			return fmt.Sprintf(i18n.T("terminal.engineFailure.unknown"), engine)
		}
		return fmt.Sprintf(i18n.T("terminal.engineFailure.silent"), engine)
	default:
		return fmt.Sprintf(i18n.T("terminal.engineFailure.unknown"), engine)
	}
}

func (p *pane) noticeColumn(app *state.App) ui.Element {
	return ui.Column().Style(
		s.Padding(8, 12), s.Radius(12), s.BorderWidth(1),
		s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
		s.Background(func() s.Color { return app.Palette.Get().Menu }),
		s.Gap(6), s.MaxWidth(s.Percent(100)),
	)
}

func (p *pane) failureBar(app *state.App) {
	ui.DynamicOn(p.Failure.Get, func(f *StartFailure) {
		if f == nil {
			return
		}
		bar := p.noticeColumn(app)
		bar.Children(func() {
			ui.Text(func() string { return failureLine(f) }).Style(
				s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
			)
			if f.Output != "" {
				ui.Text(func() string { return f.Output }).Style(
					s.Font("monospace"), s.FontSize(kit.Type(app).Meta), s.LineHeight(1.35),
					s.TextColor(func() s.Color { return app.Palette.Get().Muted }), s.MaxWidth(420),
				)
			}
			if p.leaf == "" {
				row := ui.Row().Style(s.Gap(8), s.Align(s.Center))
				row.Children(func() {
					kit.Link(app, "terminal-failure-retry", func() string {
						if p.Reopening.Get() {
							return i18n.T("terminal.reopening")
						}
						return i18n.T("terminal.retry")
					}, p.Reopen)
				})
			}
		})
	})
}

func (p *pane) failNotice(msg string) {
	if p.closed || p.parked {
		return
	}
	p.Notice.Set(Notice{Kind: NoticeOpFailed, Message: msg, Error: true})
}

func (p *pane) resumeQuota() {
	taskID := p.taskID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		err := p.m.do(ctx, "task.resumeQuota", map[string]any{"taskId": taskID}, nil)
		p.m.dispatch(func() {
			if err != nil {
				p.failNotice(kit.ErrorText(err))
				return
			}
			if p.s != nil {
				p.s.refresh(true)
			}
		})
	}()
}

func (p *pane) interruptedRow() (state.Attention, bool) {
	if p.taskID == "" {
		return state.Attention{}, false
	}
	for _, row := range p.app.Payload.Get().Attention {
		if row.Interrupted == nil {
			continue
		}
		if row.TaskID != p.taskID {
			continue
		}
		if row.TabID != "" && row.TabID != p.tabID {
			continue
		}
		return row, true
	}
	return state.Attention{}, false
}

func interruptedText(row state.Attention) string {
	in := row.Interrupted
	if in == nil {
		return ""
	}
	resuming := in.ResumingAt > 0 && float64(time.Now().UnixMilli())-in.ResumingAt < 3*60_000
	if in.Needs != nil && !resuming {
		if *in.Needs != "" {
			return fmt.Sprintf(i18n.T("terminal.interruptedMenu"), *in.Needs)
		}
		return i18n.T("terminal.interruptedNotReady")
	}
	at := ""
	if in.StoppedAt > 0 {
		at = time.UnixMilli(int64(in.StoppedAt)).Format("15:04")
	}
	if in.Reason == "restart" {
		return fmt.Sprintf(i18n.T("terminal.interruptedRestart"), at)
	}
	return fmt.Sprintf(i18n.T("terminal.interruptedExit"), at)
}

func (p *pane) resumeInterrupted(row state.Attention) {
	taskID, tabID := p.taskID, p.tabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Results []struct {
				Status string `json:"status"`
				Error  string `json:"error"`
				Code   string `json:"code"`
			} `json:"results"`
		}
		args := map[string]any{"taskId": taskID}
		if tabID != "" {
			args["tabId"] = tabID
		}
		err := p.m.do(ctx, "task.resumeInterrupted", args, &reply)
		p.m.dispatch(func() {
			if err != nil {
				p.failNotice(kit.ErrorText(err))
				return
			}
			for _, res := range reply.Results {
				if res.Status == "failed" {
					msg := res.Error
					if msg == "" {
						msg = res.Code
					}
					p.failNotice(msg)
					return
				}
			}
			if p.s != nil {
				p.s.refresh(true)
			}
		})
	}()
}

func (p *pane) dismissInterrupted(row state.Attention) {
	taskID, tabID := p.taskID, p.tabID
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		args := map[string]any{"taskId": taskID}
		if tabID != "" {
			args["tabId"] = tabID
		}
		if row.DeliveryID != "" {
			args["deliveryId"] = row.DeliveryID
		}
		err := p.m.do(ctx, "attention.dismiss", args, nil)
		p.m.dispatch(func() {
			if err != nil {
				p.failNotice(kit.ErrorText(err))
			}
		})
	}()
}

func (p *pane) interruptedBar(app *state.App) {
	ui.DynamicOn(func() string {
		row, ok := p.interruptedRow()
		if !ok {
			return ""
		}
		needs := ""
		if row.Interrupted.Needs != nil {
			needs = *row.Interrupted.Needs
		}
		return fmt.Sprintf("%v|%v|%v|%s", row.Interrupted.Reason, row.Interrupted.StoppedAt, row.Interrupted.ResumingAt, needs)
	}, func(key string) {
		if key == "" {
			return
		}
		row, ok := p.interruptedRow()
		if !ok {
			return
		}
		in := row.Interrupted
		resuming := in.ResumingAt > 0 && float64(time.Now().UnixMilli())-in.ResumingAt < 3*60_000
		bar := p.noticeColumn(app)
		bar.Children(func() {
			ui.Text(func() string { return interruptedText(row) }).Style(
				s.FontSize(kit.Type(app).Meta), s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
			ui.Row().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				if in.Needs == nil || resuming {
					kit.Link(app, "terminal-interrupted-continue", func() string {
						if resuming {
							return i18n.T("terminal.continuing")
						}
						return i18n.T("terminal.continue")
					}, func() {
						if !resuming {
							p.resumeInterrupted(row)
						}
					})
				}
				if !resuming {
					kit.Link(app, "terminal-interrupted-dismiss", func() string { return i18n.T("terminal.dismiss") }, func() {
						p.dismissInterrupted(row)
					})
				}
			})
		})
	})
}
