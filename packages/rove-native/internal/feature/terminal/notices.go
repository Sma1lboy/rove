package terminal

import (
	"encoding/json"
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
	done := func() {
		term.ClearSelection()
		p.QuoteSelected.Set(false)
	}
	if p.m.quoteEvent(p, quote) {
		done()
		return
	}
	p.pasteQuote(quote, done)
}

func (p *pane) pasteQuote(quote string, done func()) {
	ctx := ui.Current()
	keep := func(why string) {
		ctx.WriteClipboard(quote)
		kit.Toast(ctx, "error", why+" "+i18n.Peek("terminal.quoteCopied"))
	}
	leaf := p.leaf
	if leaf == "" {
		leaf = "leaf-1"
	}
	for _, task := range p.app.Payload.Peek().Tasks {
		if st := task.TabStatus[p.tabID]; task.ID == p.taskID && st.Kind == "needs-input" && (st.Pane == "" || st.Pane == leaf) {
			keep(i18n.Peek("terminal.quoteAtMenu"))
			return
		}
	}
	args := map[string]any{"taskId": p.taskID, "tabId": p.tabID, "leafId": leaf, "text": quote}
	go func() {
		var reply struct {
			Pasted bool   `json:"pasted"`
			Reason string `json:"reason"`
		}
		err := kit.Call(p.app, 15*time.Second, "term.paste", args, &reply)
		p.m.dispatch(func() {
			switch {
			case err != nil && kit.ErrorCode(err) == "UNKNOWN_OP":
				keep(i18n.Peek("terminal.quoteOldBridge"))
			case err != nil:
				keep(kit.ErrorText(err))
			case !reply.Pasted && reply.Reason == "no-agent":
				keep(i18n.Peek("terminal.quoteNoAgent"))
			case !reply.Pasted:
				keep(i18n.Peek("terminal.quoteNotReady"))
			case !p.closed && !p.parked:
				done()
			}
		})
	}()
}

func (p *pane) quoteOverlay(app *state.App) {
	ui.Show(func() bool {
		leaf := p.leaf
		return p.QuoteSelected.Get() && p.TabKind.Get() == "engine" && p.Term.Get() != nil && (leaf == "" || leaf == "leaf-1")
	}, func() {
		title := func() string { return i18n.T("terminal.quoteTitle") }
		kit.Button(app, kit.ButtonProps{Key: "terminal-quote", Label: func() string { return i18n.T("terminal.quoteAction") }, OnClick: p.quoteSelection}).
			Tooltip(title).
			Style(s.Position(s.Absolute), s.Top(44), s.Right(10), s.ZIndex(4))
	}, func() {})
}

func (p *pane) failNotice(msg string) {
	if p.closed || p.parked {
		return
	}
	p.Notice.Set(Notice{Kind: NoticeOpFailed, Message: msg, Error: true})
}

func (p *pane) resumeQuota() {
	if p.Resuming.Peek() {
		return
	}
	p.Resuming.Set(true)
	taskID := p.taskID
	kit.Go(p.app, 15*time.Second, "task.resumeQuota", map[string]any{"taskId": taskID}, func(_ json.RawMessage, err error) {
		p.Resuming.Set(false)
		if err != nil {
			p.failNotice(kit.ErrorText(err))
			return
		}
		if p.s != nil {
			p.s.refresh(true)
		}
	})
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
	args := map[string]any{"taskId": p.taskID}
	if p.tabID != "" {
		args["tabId"] = p.tabID
	}
	kit.Go(p.app, 15*time.Second, "task.resumeInterrupted", args, func(reply struct {
		Results []struct {
			Status string `json:"status"`
			Error  string `json:"error"`
			Code   string `json:"code"`
		} `json:"results"`
	}, err error) {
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
}

func (p *pane) dismissInterrupted(row state.Attention) {
	taskID, tabID := p.taskID, p.tabID
	go func() {
		args := map[string]any{"taskId": taskID}
		if tabID != "" {
			args["tabId"] = tabID
		}
		if row.DeliveryID != "" {
			args["deliveryId"] = row.DeliveryID
		}
		err := kit.Call(p.app, 10*time.Second, "attention.dismiss", args, nil)
		p.m.dispatch(func() {
			if err != nil {
				p.failNotice(kit.ErrorText(err))
			}
		})
	}()
}

func (p *pane) interrupted(app *state.App) {
	ui.Show(func() bool { _, ok := p.interruptedRow(); return ok }, func() { p.interruptedBar(app) }, func() {})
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
		return fmt.Sprintf("%v|%v|%v|%s|%v|%p", row.Interrupted.Reason, row.Interrupted.StoppedAt, row.Interrupted.ResumingAt, needs, p.EngineExited.Get(), p.Failure.Get())
	}, func(key string) {
		if key != "" {
			ui.Untrack(func() bool { p.drawInterrupted(app); return true })
		}
	})
}

func (p *pane) drawInterrupted(app *state.App) {
	row, ok := p.interruptedRow()
	if !ok {
		return
	}
	in := row.Interrupted
	resuming := in.ResumingAt > 0 && float64(time.Now().UnixMilli())-in.ResumingAt < 3*60_000
	bar := noticeColumn(app)
	bar.Style(s.Margin(4), s.NoShrink(true))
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
		if p.EngineExited.Peek() && p.Failure.Peek() != nil {
			p.failureCard(app, p.Failure.Peek())
		}
	})
}
