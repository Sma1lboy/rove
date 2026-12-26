package browser

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"net/url"
	"strings"
	"sync"
	"time"
	"unicode"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/state"
	"rove-native/internal/theme"
)

var (
	composerBridgeMu sync.Mutex
	composerBridge   feature.ComposerHandle
)

func registerComposerBridge(r *feature.Registry) {
	r.AddComposerArea(feature.ComposerArea{
		ID: "browser.composer",
		View: func(_ *state.App, h feature.ComposerHandle) {
			composerBridgeMu.Lock()
			composerBridge = h
			composerBridgeMu.Unlock()
			ui.Box()
		},
	})
}

func currentComposer() feature.ComposerHandle {
	composerBridgeMu.Lock()
	defer composerBridgeMu.Unlock()
	return composerBridge
}

func composerTabID() string {
	h := currentComposer()
	if h.TabID != nil {
		return h.TabID()
	}
	return ""
}

func hasComposer() bool {
	h := currentComposer()
	return h.AddAttachmentFor != nil || h.AddAttachmentForTab != nil
}

func cssHex(c s.Color) string {
	return fmt.Sprintf("#%02x%02x%02x", c.R, c.G, c.B)
}

type annotateConfig struct {
	Labels     map[string]string `json:"labels"`
	Accent     string            `json:"accent"`
	AccentText string            `json:"accentText"`
	Surface    string            `json:"surface"`
	Ink        string            `json:"ink"`
	Muted      string            `json:"muted"`
	Line       string            `json:"line"`
	Meta       float64           `json:"meta"`
	Body       float64           `json:"body"`
}

func overlayTypeSizes(app *state.App) (float64, float64) {
	shift := app.Prefs.Peek().UIFontSize - theme.UIFontSize
	return 12 + shift, 13 + shift
}

func annotateConfigFor(app *state.App) annotateConfig {
	p := app.Palette.Peek()
	meta, body := overlayTypeSizes(app)
	return annotateConfig{
		Labels: map[string]string{
			"pen":          i18n.Peek("browser.pen"),
			"box":          i18n.Peek("browser.box"),
			"text":         i18n.Peek("browser.text"),
			"undo":         i18n.Peek("browser.undo"),
			"addToChat":    i18n.Peek("browser.addToChat"),
			"annotateDone": i18n.Peek("browser.annotateDone"),
		},
		Accent:     cssHex(p.Accent),
		AccentText: cssHex(p.Paper),
		Surface:    cssHex(p.Surface),
		Ink:        cssHex(p.Ink),
		Muted:      cssHex(p.Muted),
		Line:       cssHex(p.Line),
		Meta:       meta,
		Body:       body,
	}
}

const destroyAnnotateExpr = `(() => { const a = window.__roveAnnotate; if (a && a.destroy) { a.destroy(); } window.__roveAnnotate = null; return true; })()`

const annotatePollExpr = `(() => { const a = window.__roveAnnotate; return a ? { result: a.result || '', count: a.count || 0 } : { result: 'gone', count: 0 }; })()`

const annotateJS = `(() => {
  const C = __CONFIG__;
  const L = C.labels;
  const old = window.__roveAnnotate;
  if (old && old.destroy) old.destroy();
  const doc = document;
  const ns = 'http://www.w3.org/2000/svg';
  const root = doc.createElement('div');
  root.id = '__rove-annotate';
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483647;overflow:hidden;touch-action:none;';
  const svg = doc.createElementNS(ns, 'svg');
  svg.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;';
  root.appendChild(svg);
  const bar = doc.createElement('div');
  bar.style.cssText = 'position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;align-items:center;gap:4px;padding:5px 6px;border-radius:12px;background:' + C.surface + ';border:1px solid ' + C.line + ';box-shadow:0 8px 28px rgba(0,0,0,0.28);font:' + C.meta + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;white-space:nowrap;';
  root.appendChild(bar);
  doc.documentElement.appendChild(root);
  let tool = 'pen';
  let marks = [];
  let draft = null;
  let typing = null;
  const api = { result: '', count: 0, tool: 'pen', destroy: null };
  window.__roveAnnotate = api;
  const mk = (glyph, label, fn) => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = glyph;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.style.cssText = 'border:0;border-radius:7px;height:28px;min-width:28px;padding:0 6px;font:' + C.meta + 'px -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;cursor:pointer;white-space:nowrap;background:transparent;color:' + C.ink + ';';
    b.addEventListener('pointerdown', e => e.stopPropagation());
    b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  };
  const penBtn = mk('✎', L.pen, () => { tool = 'pen'; api.tool = tool; render(); });
  const boxBtn = mk('□', L.box, () => { tool = 'box'; api.tool = tool; render(); });
  const textBtn = mk('T', L.text, () => { tool = 'text'; api.tool = tool; render(); });
  const undoBtn = mk('↶', L.undo, () => { if (typing) return; marks.pop(); render(); });
  const sendBtn = mk(L.addToChat, L.addToChat, () => {
    commitText();
    api.result = 'send';
    bar.style.display = 'none';
    root.style.pointerEvents = 'none';
  });
  const stopBtn = mk('×', L.annotateDone, () => {
    cancelText();
    api.result = 'cancel';
    bar.style.display = 'none';
    root.style.pointerEvents = 'none';
  });
  penBtn.style.padding = '0';
  boxBtn.style.padding = '0';
  textBtn.style.padding = '0';
  undoBtn.style.padding = '0';
  stopBtn.style.padding = '0';
  sendBtn.style.background = C.accent;
  sendBtn.style.color = C.accentText;
  sendBtn.style.padding = '0 10px';
  bar.appendChild(penBtn);
  bar.appendChild(boxBtn);
  bar.appendChild(textBtn);
  bar.appendChild(undoBtn);
  bar.appendChild(sendBtn);
  bar.appendChild(stopBtn);
  const render = () => {
    while (svg.firstChild) svg.removeChild(svg.firstChild);
    const list = draft ? marks.concat([draft]) : marks;
    for (const m of list) {
      if (m.kind === 'pen') {
        const p = doc.createElementNS(ns, 'path');
        p.setAttribute('d', m.d);
        p.setAttribute('fill', 'none');
        p.setAttribute('stroke', C.accent);
        p.setAttribute('stroke-width', '2');
        p.setAttribute('stroke-linecap', 'round');
        p.setAttribute('stroke-linejoin', 'round');
        svg.appendChild(p);
      } else if (m.kind === 'box') {
        const r = doc.createElementNS(ns, 'rect');
        r.setAttribute('x', String(m.x));
        r.setAttribute('y', String(m.y));
        r.setAttribute('width', String(m.w));
        r.setAttribute('height', String(m.h));
        r.setAttribute('rx', '2');
        r.setAttribute('fill', 'none');
        r.setAttribute('stroke', C.accent);
        r.setAttribute('stroke-width', '2');
        svg.appendChild(r);
      } else if (m.kind === 'text') {
        const t = doc.createElementNS(ns, 'text');
        t.setAttribute('x', String(m.x));
        t.setAttribute('y', String(m.y));
        t.setAttribute('fill', C.accent);
        t.setAttribute('font-size', String(C.body));
        t.setAttribute('font-weight', '600');
        t.setAttribute('font-family', 'ui-monospace,SFMono-Regular,monospace');
        t.textContent = m.text;
        svg.appendChild(t);
      }
    }
    api.count = marks.length;
    undoBtn.disabled = marks.length === 0;
    undoBtn.style.opacity = marks.length === 0 ? '0.4' : '1';
    penBtn.style.background = tool === 'pen' ? C.accent : 'transparent';
    penBtn.style.color = tool === 'pen' ? C.accentText : C.ink;
    boxBtn.style.background = tool === 'box' ? C.accent : 'transparent';
    boxBtn.style.color = tool === 'box' ? C.accentText : C.ink;
    textBtn.style.background = tool === 'text' ? C.accent : 'transparent';
    textBtn.style.color = tool === 'text' ? C.accentText : C.ink;
  };
  const at = (e) => {
    const r = root.getBoundingClientRect();
    return { x: Math.round(e.clientX - r.left), y: Math.round(e.clientY - r.top) };
  };
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); };
  let commitText = () => {};
  let cancelText = () => {};
  const startText = (p) => {
    const input = doc.createElement('input');
    input.type = 'text';
    input.setAttribute('aria-label', L.text);
    input.style.cssText = 'position:absolute;left:' + p.x + 'px;top:' + (p.y - 18) + 'px;min-width:90px;padding:2px 5px;border:1px solid ' + C.accent + ';border-radius:4px;font:600 ' + C.body + 'px ui-monospace,SFMono-Regular,monospace;background:' + C.surface + ';color:' + C.ink + ';z-index:2;outline:none;pointer-events:auto;';
    typing = { x: p.x, y: p.y, el: input };
    input.addEventListener('keydown', (ev) => {
      ev.stopPropagation();
      if (ev.isComposing || ev.keyCode === 229) return;
      if (ev.key === 'Enter') { ev.preventDefault(); commitText(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); cancelText(); }
    });
    input.addEventListener('pointerdown', (e) => e.stopPropagation());
    input.addEventListener('blur', () => { if (typing && typing.el === input) commitText(); });
    root.appendChild(input);
    input.focus();
  };
  commitText = () => {
    if (!typing) return;
    const t = typing;
    typing = null;
    if (t.el && t.el.parentNode) t.el.remove();
    const text = t.el ? t.el.value.trim() : '';
    if (text) marks.push({ kind: 'text', x: t.x, y: t.y - 4, text: text });
    render();
  };
  cancelText = () => {
    if (!typing) return;
    const t = typing;
    typing = null;
    if (t.el && t.el.parentNode) t.el.remove();
    render();
  };
  const endDraft = (e) => {
    if (!draft) return;
    stop(e);
    const d = draft;
    draft = null;
    if (d.kind !== 'box' || (d.w > 2 && d.h > 2)) marks.push(d);
    render();
  };
  root.addEventListener('pointerdown', (e) => {
    if (bar.contains(e.target)) return;
    if (typing && typing.el === e.target) return;
    if (typing) { commitText(); return; }
    if (e.button !== 0) return;
    stop(e);
    const p = at(e);
    if (tool === 'text') { startText(p); return; }
    try { root.setPointerCapture(e.pointerId); } catch (_) {}
    if (tool === 'box') draft = { kind: 'box', x0: p.x, y0: p.y, x: p.x, y: p.y, w: 0, h: 0 };
    else draft = { kind: 'pen', d: 'M' + p.x + ' ' + p.y, n: 1 };
    render();
  }, true);
  root.addEventListener('pointermove', (e) => {
    if (!draft) return;
    stop(e);
    const p = at(e);
    if (draft.kind === 'pen') {
      if (draft.n < 4000) { draft.d += ' L' + p.x + ' ' + p.y; draft.n++; }
    } else {
      draft.x = Math.min(draft.x0, p.x);
      draft.y = Math.min(draft.y0, p.y);
      draft.w = Math.abs(p.x - draft.x0);
      draft.h = Math.abs(p.y - draft.y0);
    }
    render();
  }, true);
  root.addEventListener('pointerup', endDraft, true);
  root.addEventListener('pointercancel', endDraft, true);
  for (const name of ['click', 'mousedown', 'mouseup', 'dblclick', 'contextmenu', 'auxclick']) {
    root.addEventListener(name, (e) => {
      if (bar.contains(e.target) || (typing && typing.el === e.target)) return;
      stop(e);
    }, true);
  }
  root.addEventListener('keydown', (e) => {
    if (typing && e.target === typing.el) return;
    if (e.key === 'Escape') {
      stop(e);
      cancelText();
      api.result = 'cancel';
      bar.style.display = 'none';
      root.style.pointerEvents = 'none';
      return;
    }
    stop(e);
  }, true);
  api.destroy = () => {
    if (typing && typing.el && typing.el.parentNode) typing.el.remove();
    typing = null;
    if (root.parentNode) root.parentNode.removeChild(root);
    if (window.__roveAnnotate === api) window.__roveAnnotate = null;
  };
  render();
  return true;
})()`

func buildAnnotateExpr(app *state.App) string {
	data, _ := json.Marshal(annotateConfigFor(app))
	return strings.Replace(annotateJS, "__CONFIG__", string(data), 1)
}

func (m *manager) startAnnotate(app *state.App, t *tabState) {
	if t == nil || app == nil || t.cur().URL == "" {
		return
	}
	if !hasComposer() {
		m.toast(i18n.Peek("browser.noEngine"), true)
		return
	}
	if t.cur().Annotating || t.cur().Picking {
		return
	}
	m.updateTab(t, func(tv *tabView) {
		tv.Annotating = true
		tv.AnnotateBusy = false
		tv.AnnotateTool = "pen"
		tv.AnnotateCount = 0
		tv.Picking = false
		tv.PickBusy = false
	})
	expr := buildAnnotateExpr(app)
	tabID := composerTabID()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := m.evalInTab(ctx, t, expr); err != nil {
			m.postUI(func() {
				m.updateTab(t, func(tv *tabView) { tv.Annotating = false; tv.AnnotateBusy = false })
				m.toast(strings.ReplaceAll(i18n.Peek("browser.captureFailed"), "{error}", err.Error()), true)
			})
			return
		}
		m.pollAnnotate(app, t, tabID)
	}()
}

func (m *manager) cancelAnnotate(t *tabState) {
	if t == nil {
		return
	}
	m.updateTab(t, func(tv *tabView) {
		tv.Annotating = false
		tv.AnnotateBusy = false
		tv.AnnotateCount = 0
	})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = m.evalInTab(ctx, t, destroyAnnotateExpr)
	}()
}

func (m *manager) pollAnnotate(app *state.App, t *tabState, tabID string) {
	go func() {
		ticker := time.NewTicker(200 * time.Millisecond)
		defer ticker.Stop()
		deadline := time.After(15 * time.Minute)
		for {
			select {
			case <-deadline:
				m.postUI(func() { m.cancelAnnotate(t) })
				return
			case <-ticker.C:
				ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				res, err := m.evalInTab(ctx, t, annotatePollExpr)
				cancel()
				if err != nil {
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.Annotating = false; tv.AnnotateBusy = false })
					})
					return
				}
				info, _ := res["value"].(map[string]any)
				if info == nil {
					continue
				}
				result, _ := info["result"].(string)
				count, _ := info["count"].(float64)
				switch result {
				case "send":
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.AnnotateBusy = true; tv.AnnotateCount = int(count) })
					})
					m.finishAnnotate(app, t, tabID)
					return
				case "cancel", "gone":
					if result == "cancel" {
						m.cancelAnnotate(t)
					} else {
						m.postUI(func() {
							m.updateTab(t, func(tv *tabView) {
								tv.Annotating = false
								tv.AnnotateBusy = false
								tv.AnnotateCount = 0
							})
						})
					}
					return
				default:
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.AnnotateCount = int(count) })
					})
				}
			}
		}
	}()
}

func (m *manager) failAnnotate(t *tabState, err error) {
	msg := strings.ReplaceAll(i18n.Peek("browser.captureFailed"), "{error}", err.Error())
	m.postUI(func() {
		m.updateTab(t, func(tv *tabView) {
			tv.Annotating = false
			tv.AnnotateBusy = false
			tv.AnnotateCount = 0
		})
		m.toast(msg, true)
	})
}

func (m *manager) finishAnnotate(app *state.App, t *tabState, tabID string) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		prepAny, err := m.uiDo(ctx, func() (any, error) {
			if err := m.ensureViewMain(t); err != nil {
				return nil, err
			}
			return evalPrep{id: t.id, info: t.cur(), view: t.view}, nil
		})
		if err != nil {
			m.failAnnotate(t, err)
			return
		}
		prep := prepAny.(evalPrep)
		data, err := captureViewPNG(ctx, prep.view)
		if err != nil {
			m.failAnnotate(t, err)
			return
		}
		_, _ = evalViewExpr(ctx, prep.view, destroyAnnotateExpr)
		name := "browser-" + fileHost(prep.info.URL) + ".png"
		path, kind, err := m.putAttachmentBytes(ctx, app, t.taskID, name, "image/png", data)
		if err != nil {
			m.failAnnotate(t, err)
			return
		}
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) {
				tv.Annotating = false
				tv.AnnotateBusy = false
				tv.AnnotateCount = 0
			})
			h := currentComposer()
			if !deliverAnnotateToComposer(h, t.taskID, tabID, name, path, kind) {
				m.toast(i18n.Peek("browser.noEngine"), true)
			}
		})
	}()
}

func composerIsCurrent(h feature.ComposerHandle, taskID, tabID string) bool {
	if h.TaskID == nil || h.TaskID() != taskID {
		return false
	}
	return tabID == "" || h.TabID == nil || h.TabID() == tabID
}

func deliverAnnotateToComposer(h feature.ComposerHandle, taskID, tabID, name, path, kind string) bool {
	att := feature.Attachment{Name: name, Path: path, Kind: kind}
	switch {
	case h.AddAttachmentForTab != nil:
		h.AddAttachmentForTab(taskID, tabID, att)
	case h.AddAttachmentFor != nil:
		h.AddAttachmentFor(taskID, att)
	default:
		return false
	}
	if h.Focus != nil && composerIsCurrent(h, taskID, tabID) {
		h.Focus()
	}
	return true
}

func deliverPickToComposer(h feature.ComposerHandle, taskID, tabID, text, name, path, kind string) bool {
	if h.InsertForTab == nil && h.InsertFor == nil && h.Insert == nil && h.SetDraftFor == nil && h.AddAttachmentForTab == nil && h.AddAttachmentFor == nil {
		return false
	}
	switch {
	case h.InsertForTab != nil:
		h.InsertForTab(taskID, tabID, text)
	case h.InsertFor != nil:
		h.InsertFor(taskID, text)
	case composerIsCurrent(h, taskID, tabID) && h.Insert != nil:
		h.Insert(text)
	case h.SetDraftFor != nil && h.DraftFor != nil:
		h.SetDraftFor(taskID, h.DraftFor(taskID)+text)
	}
	att := feature.Attachment{Name: name, Path: path, Kind: kind}
	switch {
	case h.AddAttachmentForTab != nil:
		h.AddAttachmentForTab(taskID, tabID, att)
	case h.AddAttachmentFor != nil:
		h.AddAttachmentFor(taskID, att)
	}
	if h.Focus != nil && composerIsCurrent(h, taskID, tabID) {
		h.Focus()
	}
	return true
}

func fileHost(raw string) string {
	u, err := url.Parse(raw)
	if err != nil || u.Hostname() == "" {
		return "page"
	}
	host := strings.ToLower(u.Hostname())
	var b strings.Builder
	for _, r := range host {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '.' {
			b.WriteRune(r)
		}
	}
	if b.Len() == 0 {
		return "page"
	}
	return b.String()
}

func (m *manager) putAttachmentBytes(ctx context.Context, app *state.App, taskID, name, mime string, data []byte) (string, string, error) {
	if app == nil {
		return "", "", errors.New("no app")
	}
	const partBytes = 512 << 10
	baseArgs := func() map[string]any {
		args := map[string]any{"name": name, "mime": mime}
		if taskID != "" {
			args["task"] = taskID
		}
		return args
	}
	kindOf := func(kind string) string {
		if kind == "" {
			return "file"
		}
		return kind
	}
	if len(data) <= partBytes {
		args := baseArgs()
		args["data"] = base64.StdEncoding.EncodeToString(data)
		var reply struct {
			Path string `json:"path"`
			Kind string `json:"kind"`
		}
		if err := app.Client.Request(ctx, "attachment.put", args, &reply); err != nil {
			return "", "", err
		}
		if reply.Path == "" {
			return "", "", errors.New("attachment.put returned no path")
		}
		return reply.Path, kindOf(reply.Kind), nil
	}
	upload := ""
	for offset := 0; offset < len(data); {
		end := min(offset+partBytes, len(data))
		args := baseArgs()
		args["offset"] = offset
		args["data"] = base64.StdEncoding.EncodeToString(data[offset:end])
		args["done"] = end == len(data)
		if upload != "" {
			args["upload"] = upload
		}
		var reply struct {
			Upload string `json:"upload"`
			Path   string `json:"path"`
			Kind   string `json:"kind"`
		}
		if err := app.Client.Request(ctx, "attachment.part", args, &reply); err != nil {
			return "", "", err
		}
		if reply.Path != "" {
			return reply.Path, kindOf(reply.Kind), nil
		}
		upload = reply.Upload
		offset = end
	}
	return "", "", errors.New("attachment upload did not finish")
}

type pickRect struct {
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type pickViewport struct {
	Width  float64 `json:"width"`
	Height float64 `json:"height"`
}

type pickedElement struct {
	URL       string            `json:"url"`
	Selector  string            `json:"selector"`
	Tag       string            `json:"tag"`
	Attrs     map[string]string `json:"attrs"`
	Text      string            `json:"text"`
	Component string            `json:"component"`
	Source    string            `json:"source"`
	Rect      pickRect          `json:"rect"`
	Viewport  pickViewport      `json:"viewport"`
}

const (
	pickMaxSelector  = 1000
	pickMaxTag       = 60
	pickMaxAttr      = 120
	pickMaxClass     = 80
	pickMaxText      = 200
	pickMaxURL       = 2000
	pickMaxViewport  = 32768
	pickMaxComponent = 200
	pickMaxSource    = 400
)

var pickAttrOrder = []string{"id", "role", "aria-label", "name", "type", "href", "class"}

func stripPickControl(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r == '\n' || r == '\r' || r == '\t':
			b.WriteRune(' ')
		case unicode.IsControl(r):
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}

func truncPick(s string, maxChars int, ellipsis bool) string {
	runes := []rune(s)
	if len(runes) <= maxChars {
		return s
	}
	if ellipsis {
		return string(runes[:maxChars]) + "…"
	}
	return string(runes[:maxChars])
}

func clampPick(v, lo, hi float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return lo
	}
	if v < lo {
		return lo
	}
	if v > hi {
		return hi
	}
	return v
}

func clampViewport(v, def float64) float64 {
	if math.IsNaN(v) || math.IsInf(v, 0) || v <= 0 {
		return def
	}
	if v > pickMaxViewport {
		return pickMaxViewport
	}
	return v
}

func pickViewportFor(ctx context.Context, view *mygo.WebView, fallback pickViewport) (float64, float64) {
	vw := clampViewport(fallback.Width, 1024)
	vh := clampViewport(fallback.Height, 768)
	val, err := evalViewExpr(ctx, view, "(() => ({ w: window.innerWidth, h: window.innerHeight }))()")
	if err == nil {
		if m, ok := val.(map[string]any); ok {
			if w, ok := m["w"].(float64); ok && w > 0 && w <= pickMaxViewport {
				vw = w
			}
			if h, ok := m["h"].(float64); ok && h > 0 && h <= pickMaxViewport {
				vh = h
			}
		}
	}
	return vw, vh
}

func sanitizePick(p pickedElement, liveURL string, vw, vh float64) pickedElement {
	vw = clampViewport(vw, 1024)
	vh = clampViewport(vh, 768)
	out := pickedElement{
		URL:       truncPick(strings.TrimSpace(stripPickControl(liveURL)), pickMaxURL, false),
		Selector:  truncPick(strings.TrimSpace(stripPickControl(p.Selector)), pickMaxSelector, false),
		Tag:       truncPick(strings.TrimSpace(stripPickControl(p.Tag)), pickMaxTag, false),
		Attrs:     map[string]string{},
		Text:      truncPick(strings.Join(strings.Fields(stripPickControl(p.Text)), " "), pickMaxText, true),
		Component: truncPick(strings.Join(strings.Fields(stripPickControl(p.Component)), " "), pickMaxComponent, false),
		Source:    truncPick(strings.Join(strings.Fields(stripPickControl(p.Source)), " "), pickMaxSource, false),
	}
	if out.Tag == "" {
		out.Tag = "element"
	}
	for _, k := range pickAttrOrder {
		v, ok := p.Attrs[k]
		if !ok {
			continue
		}
		v = strings.TrimSpace(stripPickControl(v))
		if v == "" {
			continue
		}
		if k == "class" {
			out.Attrs[k] = truncPick(v, pickMaxClass, true)
		} else {
			out.Attrs[k] = truncPick(v, pickMaxAttr, false)
		}
	}
	x := clampPick(p.Rect.X, 0, vw)
	y := clampPick(p.Rect.Y, 0, vh)
	w := clampPick(p.Rect.Width, 0, vw-x)
	h := clampPick(p.Rect.Height, 0, vh-y)
	out.Rect = pickRect{X: x, Y: y, Width: w, Height: h}
	out.Viewport = pickViewport{Width: vw, Height: vh}
	return out
}

func formatPickText(p pickedElement) string {
	attrs := ""
	keys := []string{"id", "role", "aria-label", "name", "type", "href", "class"}
	for _, k := range keys {
		if v := p.Attrs[k]; v != "" {
			attrs += ` ` + k + `="` + v + `"`
		}
	}
	lines := []string{
		"Picked element on " + p.URL,
		"selector: " + p.Selector,
		"element: <" + p.Tag + attrs + ">",
	}
	if p.Component != "" || p.Source != "" {
		parts := make([]string, 0, 2)
		if p.Component != "" {
			parts = append(parts, p.Component)
		}
		if p.Source != "" {
			parts = append(parts, "("+p.Source+")")
		}
		lines = append(lines, "component: "+strings.Join(parts, " "))
	}
	if p.Text != "" {
		lines = append(lines, `text: "`+p.Text+`"`)
	}
	lines = append(lines, fmt.Sprintf("box: %d×%d at (%d, %d) in a %d×%d viewport",
		int(p.Rect.Width), int(p.Rect.Height), int(p.Rect.X), int(p.Rect.Y),
		int(p.Viewport.Width), int(p.Viewport.Height)))
	return strings.Join(lines, "\n") + "\n"
}

const pickPollExpr = `(() => { const p = window.__rovePick; if (!p) return {gone:true}; return p.result || {waiting:true}; })()`

const destroyPickExpr = `(() => { const p = window.__rovePick; if (p) { try { if (p.cancel) p.cancel(); } catch (_) {} } window.__rovePick = null; return true; })()`

const pickJS = `(() => {
  const C = __CONFIG__;
  const old = window.__rovePick;
  if (old && old.cancel) { try { old.cancel(); } catch (_) {} }
  const doc = document;
  const style = doc.createElement('style');
  style.textContent = '*{cursor:crosshair!important}';
  const box = doc.createElement('div');
  box.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #e5734a;background:rgba(229,115,74,.12);border-radius:2px;box-sizing:border-box;display:none;';
  const label = doc.createElement('div');
  label.style.cssText = 'position:absolute;left:-2px;bottom:100%;margin-bottom:2px;padding:1px 5px;font:' + C.meta + 'px/16px ui-monospace,monospace;white-space:nowrap;color:#fff;background:#e5734a;border-radius:2px;';
  box.appendChild(label);
  doc.documentElement.append(style, box);
  const api = { result: null, cancel: null };
  window.__rovePick = api;
  let current = null;
  let done = false;
  const selectorOf = (el) => {
    const parts = [];
    let node = el;
    while (node && node.nodeName.toLowerCase() !== 'html') {
      const tag = node.nodeName.toLowerCase();
      if (node.id && /^[A-Za-z][\w-]*$/.test(node.id) && doc.getElementById(node.id) === node) {
        parts.unshift('#' + node.id);
        break;
      }
      const parent = node.parentElement;
      const same = parent ? Array.prototype.filter.call(parent.children, (c) => c.nodeName === node.nodeName) : [];
      parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(node) + 1) + ')' : tag);
      node = parent;
    }
    return parts.join(' > ');
  };
  const at = (e) => {
    const el = doc.elementFromPoint(e.clientX, e.clientY);
    return el && el !== box && el !== label && !box.contains(el) ? el : null;
  };
  const reactOf = (el) => {
    let fiber;
    try {
      const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
      fiber = key ? el[key] : undefined;
    } catch (_) { return {}; }
    let component;
    let source;
    for (let hops = 0; fiber && hops < 50 && !(component && source); hops++) {
      try {
        const s = fiber._debugSource;
        if (!source && s && s.fileName) source = s.lineNumber ? s.fileName + ':' + s.lineNumber : s.fileName;
        const type = fiber.type;
        let named;
        if (typeof type === 'function') named = type;
        else if (type && typeof type === 'object') named = type.render || type.type;
        if (!component && named) component = (type && type.displayName) || named.displayName || named.name || undefined;
      } catch (_) {}
      fiber = fiber.return || undefined;
    }
    const out = {};
    if (component) out.component = String(component);
    if (source) out.source = String(source);
    return out;
  };
  const cleanup = (result) => {
    if (done) return;
    done = true;
    winRemove('mousemove', move, true);
    winRemove('click', click, true);
    winRemove('keydown', key, true);
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick']) winRemove(type, swallow, true);
    if (style.parentNode) style.remove();
    if (box.parentNode) box.remove();
    api.result = result || { cancelled: true };
  };
  const winRemove = (type, fn, capture) => window.removeEventListener(type, fn, capture);
  const swallow = (e) => { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); };
  const move = (e) => {
    current = at(e) || current;
    if (!current) return;
    const r = current.getBoundingClientRect();
    box.style.display = 'block';
    box.style.left = r.left + 'px';
    box.style.top = r.top + 'px';
    box.style.width = r.width + 'px';
    box.style.height = r.height + 'px';
    label.textContent = current.tagName.toLowerCase() + ' ' + Math.round(r.width) + '×' + Math.round(r.height);
    label.style.top = r.top < 20 ? '100%' : '';
    label.style.bottom = r.top < 20 ? 'auto' : '100%';
  };
  const click = (e) => {
    swallow(e);
    const el = at(e) || current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const attrs = {};
    for (const name of ['id', 'role', 'aria-label', 'name', 'type', 'href']) {
      const v = el.getAttribute(name);
      if (v) attrs[name] = v.slice(0, 120);
    }
    const cls = el.getAttribute('class');
    if (cls) attrs.class = cls.length > 80 ? cls.slice(0, 80) + '…' : cls;
    const text = ((el.innerText !== undefined ? el.innerText : el.textContent) || '').replace(/\s+/g, ' ').trim();
    const meta = reactOf(el);
    cleanup({
      picked: {
        url: window.location.href,
        selector: selectorOf(el),
        tag: el.tagName.toLowerCase(),
        attrs: attrs,
        text: text.length > 200 ? text.slice(0, 200) + '…' : text,
        ...(meta.component ? { component: meta.component } : {}),
        ...(meta.source ? { source: meta.source } : {}),
        rect: { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) },
        viewport: { width: window.innerWidth, height: window.innerHeight }
      }
    });
  };
  const key = (e) => {
    if (e.key !== 'Escape') return;
    swallow(e);
    cleanup({ cancelled: true });
  };
  window.addEventListener('mousemove', move, true);
  window.addEventListener('click', click, true);
  window.addEventListener('keydown', key, true);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick']) window.addEventListener(type, swallow, true);
  api.cancel = () => cleanup({ cancelled: true });
  return true;
})()`

func buildPickExpr(app *state.App) string {
	meta, _ := overlayTypeSizes(app)
	data, _ := json.Marshal(map[string]any{"meta": meta})
	return strings.Replace(pickJS, "__CONFIG__", string(data), 1)
}

func (m *manager) startPick(app *state.App, t *tabState) {
	if t == nil || app == nil || t.cur().URL == "" {
		return
	}
	if !hasComposer() {
		m.toast(i18n.Peek("browser.noEngine"), true)
		return
	}
	if t.cur().Picking || t.cur().Annotating {
		return
	}
	m.updateTab(t, func(tv *tabView) {
		tv.Picking = true
		tv.PickBusy = false
		tv.Annotating = false
		tv.AnnotateBusy = false
	})
	expr := buildPickExpr(app)
	tabID := composerTabID()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := m.evalInTab(ctx, t, expr); err != nil {
			m.postUI(func() {
				m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
				m.toast(strings.ReplaceAll(i18n.Peek("browser.captureFailed"), "{error}", err.Error()), true)
			})
			return
		}
		m.pollPick(app, t, tabID)
	}()
}

func (m *manager) cancelPick(t *tabState) {
	if t == nil {
		return
	}
	m.updateTab(t, func(tv *tabView) {
		tv.Picking = false
		tv.PickBusy = false
	})
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = m.evalInTab(ctx, t, destroyPickExpr)
	}()
}

func (m *manager) pollPick(app *state.App, t *tabState, tabID string) {
	go func() {
		ticker := time.NewTicker(150 * time.Millisecond)
		defer ticker.Stop()
		deadline := time.After(15 * time.Minute)
		for {
			select {
			case <-deadline:
				m.postUI(func() { m.cancelPick(t) })
				return
			case <-ticker.C:
				ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
				res, err := m.evalInTab(ctx, t, pickPollExpr)
				cancel()
				if err != nil {
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
					})
					return
				}
				info, _ := res["value"].(map[string]any)
				if info == nil {
					continue
				}
				if _, waiting := info["waiting"]; waiting {
					continue
				}
				if _, gone := info["gone"]; gone {
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
					})
					return
				}
				if _, cancelled := info["cancelled"]; cancelled {
					go func() {
						ctx2, cancel2 := context.WithTimeout(context.Background(), 5*time.Second)
						defer cancel2()
						_, _ = m.evalInTab(ctx2, t, destroyPickExpr)
					}()
					m.postUI(func() {
						m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
					})
					return
				}
				pickedRaw, ok := info["picked"]
				if !ok {
					continue
				}
				data, err := json.Marshal(pickedRaw)
				if err != nil {
					m.postUI(func() { m.cancelPick(t) })
					return
				}
				var picked pickedElement
				if err := json.Unmarshal(data, &picked); err != nil {
					m.postUI(func() { m.cancelPick(t) })
					return
				}
				m.postUI(func() {
					m.updateTab(t, func(tv *tabView) { tv.PickBusy = true })
				})
				m.finishPick(app, t, tabID, picked)
				return
			}
		}
	}()
}

func (m *manager) finishPick(app *state.App, t *tabState, tabID string, picked pickedElement) {
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
		defer cancel()
		prepAny, err := m.uiDo(ctx, func() (any, error) {
			if err := m.ensureViewMain(t); err != nil {
				return nil, err
			}
			return evalPrep{id: t.id, info: t.cur(), view: t.view}, nil
		})
		if err != nil {
			m.failPick(t, err)
			return
		}
		prep := prepAny.(evalPrep)
		vw, vh := pickViewportFor(ctx, prep.view, picked.Viewport)
		picked = sanitizePick(picked, prep.info.URL, vw, vh)
		_, _ = evalViewExpr(ctx, prep.view, destroyPickExpr)
		data, err := captureViewPNG(ctx, prep.view)
		if err != nil {
			m.failPick(t, err)
			return
		}
		rect := map[string]float64{
			"x":      max(0, picked.Rect.X-12),
			"y":      max(0, picked.Rect.Y-12),
			"width":  picked.Rect.Width + 24,
			"height": picked.Rect.Height + 24,
		}
		rect["width"] = max(1, min(picked.Viewport.Width, picked.Rect.X+picked.Rect.Width+12)-rect["x"])
		rect["height"] = max(1, min(picked.Viewport.Height, picked.Rect.Y+picked.Rect.Height+12)-rect["y"])
		cropped, cerr := cropPNG(data, rect, picked.Viewport.Width)
		if cerr != nil {
			m.failPick(t, cerr)
			return
		}
		data = cropped
		name := "element-" + fileHost(prep.info.URL) + ".png"
		path, kind, err := m.putAttachmentBytes(ctx, app, t.taskID, name, "image/png", data)
		if err != nil {
			m.failPick(t, err)
			return
		}
		text := formatPickText(picked)
		m.postUI(func() {
			m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
			h := currentComposer()
			if !deliverPickToComposer(h, t.taskID, tabID, text, name, path, kind) {
				m.toast(i18n.Peek("browser.noEngine"), true)
			}
		})
	}()
}

func (m *manager) failPick(t *tabState, err error) {
	msg := strings.ReplaceAll(i18n.Peek("browser.captureFailed"), "{error}", err.Error())
	m.postUI(func() {
		m.updateTab(t, func(tv *tabView) { tv.Picking = false; tv.PickBusy = false })
		m.toast(msg, true)
	})
}
