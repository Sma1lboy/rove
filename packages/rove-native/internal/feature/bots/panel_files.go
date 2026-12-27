package bots

import (
	"context"
	"fmt"
	"strings"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

var pnDocNames = []string{"SOUL.md", "MEMORY.md"}

type pnDoc struct {
	name     string
	mode     string
	draft    *ui.Signal[string]
	ask      *ui.Signal[string]
	query    *ui.Signal[string]
	has      bool
	base     string
	conflict *string
	saved    *string
	busy     bool
	open     bool
	focus    bool
}

func (p *panelState) doc(id, name string) *pnDoc {
	b := p.bot(id)
	d := b.docs[name]
	if d == nil {
		d = &pnDoc{name: name, draft: ui.NewSignal(""), ask: ui.NewSignal(""), query: ui.NewSignal("")}
		b.docs[name] = d
	}
	return d
}

func (d *pnDoc) unsaved() bool { return d.has && (d.draft.Peek() != d.base || d.conflict != nil) }

func (d *pnDoc) latest() string {
	if d.conflict != nil {
		return *d.conflict
	}
	return d.base
}

func (d *pnDoc) added() string {
	if d.conflict != nil && strings.HasPrefix(*d.conflict, d.base) {
		return (*d.conflict)[len(d.base):]
	}
	return ""
}

func (p *panelState) docText(id string, d *pnDoc) string {
	if d.saved != nil {
		return *d.saved
	}
	return p.bot(id).files.val.Files[d.name]
}

func (p *panelState) enterDocs(id string) {
	for _, name := range pnDocNames {
		d := p.doc(id, name)
		d.open = false
		d.query.Set("")
		d.saved = nil
		d.mode = ""
		if d.unsaved() {
			d.mode, d.focus = "edit", true
		}
	}
}

func (p *panelState) reloadDocs(id string) {
	for _, name := range pnDocNames {
		p.doc(id, name).saved = nil
	}
	p.loadFiles(id)
}

func (d *pnDoc) clear() {
	d.draft.Set("")
	d.has, d.base, d.conflict = false, "", nil
}

func (p *panelState) leaveDoc(d *pnDoc) {
	if !d.unsaved() {
		d.clear()
	}
	d.mode = ""
	p.bump()
}

func (p *panelState) editDoc(id string, d *pnDoc) {
	if d.busy {
		return
	}
	if d.unsaved() {
		d.mode, d.focus = "edit", true
		p.bump()
		return
	}
	d.busy = true
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply pnFiles
		err := p.m.do(ctx, "bots.files", map[string]any{"taskId": id}, &reply)
		p.m.post(func() {
			d.busy = false
			if err != nil {
				kit.Toast(p.ctx, "error", kit.ErrorText(err))
				p.bump()
				return
			}
			fresh := reply.Files[d.name]
			d.saved = &fresh
			d.draft.Set(fresh)
			d.has, d.base, d.conflict = true, fresh, nil
			d.mode, d.focus = "edit", true
			p.bump()
		})
	}()
}

func (p *panelState) saveDoc(id string, d *pnDoc) {
	text, latest := d.draft.Peek(), d.latest()
	if d.busy || !d.has || text == latest {
		return
	}
	d.busy = true
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		conflict, err := p.m.saveFileSync(ctx, id, d.name, text, latest)
		p.m.post(func() {
			d.busy = false
			switch {
			case err != nil:
				kit.Toast(p.ctx, "error", kit.ErrorText(err))
			case conflict != nil:
				d.saved, d.conflict = conflict, conflict
			default:
				d.saved = &text
				if d.draft.Peek() == text {
					d.clear()
					d.mode = ""
				} else {
					d.base, d.conflict = text, nil
				}
			}
			p.bump()
		})
	}()
}

func (p *panelState) mergeAdded(d *pnDoc) {
	if d.conflict == nil {
		return
	}
	added, cur := d.added(), d.draft.Peek()
	join := ""
	if !strings.HasSuffix(cur, "\n") && !strings.HasPrefix(added, "\n") {
		join = "\n"
	}
	d.draft.Set(cur + join + added)
	d.base, d.conflict = *d.conflict, nil
	p.bump()
}

func (p *panelState) cancelDoc(d *pnDoc) {
	text, base, conflict := d.draft.Peek(), d.base, d.conflict
	lost := d.unsaved()
	d.mode = ""
	d.clear()
	p.bump()
	if lost {
		kit.ToastAction(p.ctx, "", i18n.T("botpanel.dropped"), i18n.T("botpanel.restore"), func() {
			if d.has {
				return
			}
			d.draft.Set(text)
			d.has, d.base, d.conflict = true, base, conflict
			d.mode, d.focus = "edit", true
			p.bump()
		})
	}
}

func (p *panelState) cancelAsk(d *pnDoc) {
	text := d.ask.Peek()
	d.mode = ""
	d.ask.Set("")
	p.bump()
	if strings.TrimSpace(text) != "" {
		kit.ToastAction(p.ctx, "", i18n.T("botpanel.dropped"), i18n.T("botpanel.restore"), func() {
			if d.ask.Peek() == "" {
				d.ask.Set(text)
			}
			d.mode, d.focus = "ask", true
			p.bump()
		})
	}
}

func (p *panelState) sendAsk(id string, d *pnDoc) {
	raw := d.ask.Peek()
	what := strings.TrimSpace(raw)
	if what == "" {
		return
	}
	d.ask.Set("")
	d.mode = ""
	tab := p.engineTab(id)
	prompt := fmt.Sprintf(i18n.Peek("botpanel.fileAskPrompt"), d.name, what)
	queued := p.working(id)
	once := p.m.onceToken("ask/"+id+"/"+d.name, prompt)
	p.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		args := map[string]any{"taskId": id, "tabId": tab, "prompt": prompt, "once": once}
		if queued {
			args["queue"] = true
		}
		err := p.m.do(ctx, "tab.send", args, nil)
		p.m.post(func() {
			if err == nil {
				p.m.clearOnce("ask/"+id+"/"+d.name, prompt)
				return
			}
			if d.ask.Peek() == "" {
				d.ask.Set(raw)
				d.mode = "ask"
			}
			kit.Toast(p.ctx, "error", fmt.Sprintf(i18n.T("botpanel.askFailed"), kit.ErrorText(err)))
			p.bump()
		})
	}()
}
