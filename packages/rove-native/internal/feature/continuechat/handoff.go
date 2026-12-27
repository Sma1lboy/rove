package continuechat

import (
	"context"
	"strings"
	"time"

	"rove-native/internal/feature"
	"rove-native/internal/state"
)

// load fetches what the form shows before anything is written.
func (p *page) load(f *form) {
	task, _ := p.task(f.c.TaskID)
	f.seq++
	f.err.Set("")
	switch f.kind() {
	case state.ContinueFork:
		p.picker.Reset(feature.EngineSet{}, "", machineOf(task))
	case state.ContinueRunAgain:
		if b := f.brief.Peek(); b != nil {
			p.picker.Reset(wantOf(b), "", machineOf(task))
			return
		}
		p.picker.Reset(feature.EngineSet{}, "", machineOf(task))
		f.loading.Set(true)
		go p.loadBrief(f, f.seq)
	case state.ContinueHandoff:
		if f.avoid == "" && task.Engine != nil {
			f.avoid = task.Engine.ID
		}
		p.picker.Reset(feature.EngineSet{}, f.avoid, "")
		f.status.Set("")
		f.loading.Set(true)
		engine := ""
		if task.Engine != nil {
			engine = task.Engine.Name
		}
		go p.loadHandoff(f, f.seq, engine, task.Name())
	}
}

// loadHandoff reads the source tab and the brief the user reviews before it is sent.
func (p *page) loadHandoff(f *form, seq int, taskEngine, taskName string) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	var tabs struct {
		Tabs []struct {
			ID             string `json:"id"`
			Title          string `json:"title"`
			EngineName     string `json:"engineName"`
			EngineProtocol string `json:"engineProtocol"`
			Status         *struct {
				Reason string `json:"reason"`
			} `json:"status"`
		} `json:"tabs"`
	}
	var brief struct {
		Kind   string `json:"kind"`
		Prompt string `json:"prompt"`
	}
	tabsErr := p.app.Client.Request(ctx, "task.tabs", map[string]any{"taskId": f.c.TaskID}, &tabs)
	briefErr := p.app.Client.Request(ctx, "tab.handoff", map[string]any{"taskId": f.c.TaskID, "tabId": f.c.TabID, "review": true}, &brief)
	p.app.Post(func() {
		if seq != f.seq {
			return
		}
		f.loading.Set(false)
		engine, name, protocol := taskEngine, taskName, f.avoid
		for _, t := range tabs.Tabs {
			if tabsErr != nil || t.ID != f.c.TabID {
				continue
			}
			f.replace = t.Status != nil && t.Status.Reason == "dead"
			if t.EngineName != "" {
				engine = t.EngineName
			}
			if name == "" {
				name = t.Title
			}
			if t.EngineProtocol != "" {
				protocol = t.EngineProtocol
			}
		}
		if name == "" {
			name = f.c.TabID
		}
		f.source = strings.TrimPrefix(engine+" · "+name, " · ")
		if protocol != f.avoid {
			f.avoid = protocol
			if p.current() == f {
				p.picker.Reset(feature.EngineSet{}, protocol, "")
			}
		}
		switch {
		case briefErr == nil && brief.Kind == "handoff" && brief.Prompt != "":
			// An edited brief wins over a freshly read one.
			if strings.TrimSpace(f.prompt.Peek()) == "" {
				f.prompt.Set(brief.Prompt)
			}
		case briefErr == nil && brief.Kind == "no-transcript":
			f.status.Set("missing")
		default:
			f.status.Set("failed")
		}
	})
}

func (p *page) loadBrief(f *form, seq int) {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Task rerunBrief `json:"task"`
	}
	err := p.app.Client.Request(ctx, "task.get", map[string]any{"taskId": f.c.TaskID, "rerun": true}, &reply)
	p.app.Post(func() {
		if seq != f.seq {
			return
		}
		f.loading.Set(false)
		if err != nil {
			f.err.Set(errorText(err))
			return
		}
		brief := reply.Task
		f.brief.Set(&brief)
		if strings.TrimSpace(brief.Prompt) == "" {
			f.err.Set(peek("continuechat.runAgainNoPrompt"))
		}
		if p.current() == f {
			task, _ := p.task(f.c.TaskID)
			p.picker.Reset(wantOf(&brief), "", machineOf(task))
		}
	})
}
