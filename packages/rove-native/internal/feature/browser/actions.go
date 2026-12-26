package browser

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/png"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/egoist/mygo"
)

type browserErr struct {
	code string
	msg  string
}

func (e *browserErr) Error() string { return e.code + ": " + e.msg }

func browserErrorf(code, format string, args ...any) error {
	return &browserErr{code: code, msg: fmt.Sprintf(format, args...)}
}

var evalErrRe = regexp.MustCompile(`(?s)^(?:Error:\s*)?([A-Z][A-Z0-9_]{2,}):\s*(.*)$`)

func mapEvalError(err error) error {
	if err == nil {
		return nil
	}
	msg := strings.TrimPrefix(err.Error(), "mygo: javascript error: ")
	if m := evalErrRe.FindStringSubmatch(strings.TrimSpace(msg)); m != nil {
		return &browserErr{code: m[1], msg: m[2]}
	}
	return &browserErr{code: "EVAL_ERROR", msg: msg}
}

func (m *manager) evalRaw(ctx context.Context, t *tabState, expr string) (any, error) {
	if t == nil || t.view == nil || t.view.IsDestroyed() {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view; open the browser panel and load the tab first")
	}
	val, err := t.view.Page().EvalContext(ctx, expr)
	if err != nil {
		return nil, mapEvalError(err)
	}
	return val, nil
}

func (m *manager) ensureViewMain(t *tabState) error {
	if t == nil {
		return browserErrorf("NOT_FOUND", "no such tab")
	}
	if m.window == nil {
		return browserErrorf("BROWSER_UNAVAILABLE", "the browser panel has not been opened in this window yet")
	}
	if t.view == nil {
		viewerFor(m, m.window, t)
	}
	if t.view == nil {
		if msg := t.cur().Error; msg != "" {
			return browserErrorf("BROWSER_UNAVAILABLE", "cannot create web view: %s", msg)
		}
		return browserErrorf("BROWSER_UNAVAILABLE", "cannot create web view")
	}
	cur := t.cur()
	if cur.URL != "" && t.loaded != cur.URL {
		m.ensureLoaded(m.window, t)
	}
	return nil
}

func (m *manager) emitAction(t *tabState, kind, detail string) {
	if t == nil {
		return
	}
	at := float64(time.Now().UnixMilli())
	m.updateTab(t, func(tv *tabView) {
		tv.Action = kind
		tv.ActionAt = at
	})
	_ = detail
}

func resolveActionArgs(t *tabState, ref, selector string) (map[string]any, error) {
	if ref == "" && selector == "" {
		return nil, browserErrorf("BAD_FLAG", "step requires either ref (@eN) or selector")
	}
	args := map[string]any{"selector": selector, "refLabel": ref}
	if ref != "" {
		id, ok := t.refs[ref]
		if !ok {
			return nil, browserErrorf("STALE_REF", "unknown snapshot ref %q — run snap first to obtain current @eN refs", ref)
		}
		args["refId"] = id
	}
	return args, nil
}

const actionJS = `(() => {
const a = __ARGS__;
const fail = (code, msg) => { throw new Error(code + ': ' + msg) };
const store = window.__roveBrowser || (window.__roveBrowser = {refs: new Map(), els: new Map(), next: 0});
const qsel = (sel) => {
  const direct = document.querySelector(sel);
  if (direct) return direct;
  const all = document.querySelectorAll('*');
  for (const el of all) { if (el.shadowRoot) { const hit = el.shadowRoot.querySelector(sel); if (hit) return hit; } }
  return null;
};
const resolveOpt = () => {
  if (a.refId != null) {
    const el = store.refs.get(a.refId);
    if (!el) fail('STALE_REF', 'unknown snapshot ref ' + (a.refLabel || '') + ' — run snap again');
    if (!el.isConnected) fail('NOT_FOUND', 'snapshot ref ' + (a.refLabel || '') + ' is no longer attached');
    return el;
  }
  if (a.selector) {
    const el = qsel(a.selector);
    if (!el) {
      fail('NOT_FOUND', 'selector not found: ' + a.selector + ' (content inside a closed shadow root is not reachable from script)');
    }
    return el;
  }
  return null;
};
const isFile = (el) => el && el.matches && el.matches('input[type=file]');
const setInputValue = (el, val) => {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value') && Object.getOwnPropertyDescriptor(proto, 'value').set;
  if (setter) setter.call(el, val); else el.value = val;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
};
const editable = (el) => {
  if (!el) return false;
  const tag = el.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    return !['checkbox','radio','button','submit','reset','file','image','hidden','range','color'].includes(t);
  }
  return el.isContentEditable === true;
};
if (a.kind === 'click') {
  const el = resolveOpt();
  if (isFile(el)) fail('UNSUPPORTED', 'file inputs need the native file picker; interacting with input[type=file] is not supported');
  if (el.disabled || el.getAttribute('aria-disabled') === 'true') fail('DISABLED', 'target is disabled');
  el.scrollIntoView({ block: 'center', inline: 'center' });
  el.focus && el.focus();
  el.click();
  return true;
}
if (a.kind === 'hover') {
  const el = resolveOpt();
  el.scrollIntoView({ block: 'center', inline: 'center' });
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) fail('NOT_VISIBLE', 'target element has no visible box to hover');
  const opts = { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 };
  el.dispatchEvent(new PointerEvent('pointerover', opts));
  el.dispatchEvent(new PointerEvent('pointerenter', { ...opts, bubbles: false }));
  el.dispatchEvent(new MouseEvent('mouseover', opts));
  el.dispatchEvent(new MouseEvent('mousemove', opts));
  return true;
}
if (a.kind === 'focus') {
  const el = resolveOpt();
  el.focus();
  if (document.activeElement !== el) fail('NOT_FOCUSABLE', 'target did not take focus');
  return true;
}
if (a.kind === 'fill') {
  const el = resolveOpt();
  if (isFile(el)) fail('UNSUPPORTED', 'file inputs need the native file picker; fill is not supported on input[type=file]');
  el.focus && el.focus();
  if (el.isContentEditable) {
    el.textContent = String(a.value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  } else if (editable(el)) {
    setInputValue(el, String(a.value));
  } else {
    fail('NOT_EDITABLE', 'target is not an editable field');
  }
  return true;
}
if (a.kind === 'type') {
  const target = resolveOpt();
  if (target) {
    if (isFile(target)) fail('UNSUPPORTED', 'file inputs need the native file picker; type is not supported on input[type=file]');
    target.focus && target.focus();
  }
  const el = target || document.activeElement;
  if (isFile(el)) fail('UNSUPPORTED', 'file inputs need the native file picker');
  if (!editable(el)) fail('NOT_EDITABLE', 'no editable element is focused');
  if (el.isContentEditable) {
    el.textContent = (el.textContent || '') + String(a.text);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } else {
    setInputValue(el, String(el.value || '') + String(a.text));
  }
  return true;
}
if (a.kind === 'select') {
  const el = resolveOpt();
  if (el.tagName !== 'SELECT') fail('NOT_EDITABLE', 'select requires a <select> element');
  const want = String(a.value);
  const opt = Array.from(el.options).find((o) => o.value === want || (o.textContent || '').trim() === want);
  if (!opt) fail('NOT_FOUND', 'option not found: ' + want);
  el.value = opt.value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return true;
}
if (a.kind === 'check') {
  const el = resolveOpt();
  if (isFile(el)) fail('UNSUPPORTED', 'file inputs need the native file picker');
  const role = (el.getAttribute('role') || '').toLowerCase();
  const isCheck = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio') || ['checkbox','radio','switch'].includes(role);
  if (!isCheck) fail('NOT_CHECKABLE', 'check requires a checkbox, radio or switch');
  const want = a.checked !== false;
  const read = () => (el.tagName === 'INPUT') ? Boolean(el.checked) : el.getAttribute('aria-checked') === 'true';
  if (read() !== want) el.click();
  if (read() !== want) fail('NOT_CHECKABLE', 'control did not change checked state');
  return true;
}
if (a.kind === 'scroll') {
  const el = resolveOpt();
  if (el) { el.scrollIntoView({ block: 'center', inline: 'center' }); return true; }
  const x = a.x == null ? 0 : Number(a.x);
  const y = a.y == null ? 400 : Number(a.y);
  window.scrollBy(x, y);
  return true;
}
if (a.kind === 'press') {
  const el = resolveOpt();
  if (el) {
    if (isFile(el)) fail('UNSUPPORTED', 'file inputs need the native file picker; press is not supported on input[type=file]');
    el.focus && el.focus();
  }
  const active = el || document.activeElement;
  if (isFile(active)) fail('UNSUPPORTED', 'file inputs need the native file picker; press is not supported on input[type=file]');
  const key = String(a.key);
  const fire = (target, type) => target.dispatchEvent(new KeyboardEvent(type, { key: key, bubbles: true, cancelable: true }));
  if (key === 'Enter') {
    if (active && active.tagName === 'INPUT' && active.form) {
      fire(active, 'keydown');
      if (active.form.requestSubmit) active.form.requestSubmit(); else active.form.submit();
      fire(active, 'keyup');
      return true;
    }
    if (active && (active.tagName === 'BUTTON' || active.tagName === 'A' || active.getAttribute('role') === 'button')) {
      fire(active, 'keydown'); active.click(); fire(active, 'keyup'); return true;
    }
  }
  if (key === ' ' || key === 'Spacebar') {
    if (active && (active.tagName === 'BUTTON' || active.tagName === 'A' || active.getAttribute('role') === 'button' || active.getAttribute('role') === 'checkbox' || active.type === 'checkbox' || active.type === 'radio')) {
      fire(active, 'keydown'); active.click(); fire(active, 'keyup'); return true;
    }
  }
  if (key === 'Tab') {
    const focusables = Array.from(document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')).filter((n) => !n.disabled && n.tabIndex >= 0 && n.getBoundingClientRect().width > 0);
    if (focusables.length) {
      let i = focusables.indexOf(document.activeElement);
      i = (i + (a.mods === 'shift' ? -1 : 1) + focusables.length) % focusables.length;
      focusables[i].focus();
    }
    return true;
  }
  if ((key === 'Backspace' || key === 'Delete') && editable(active)) {
    const val = String(active.value || '');
    setInputValue(active, key === 'Backspace' ? val.slice(0, -1) : val.slice(1));
    return true;
  }
  if ((key.length === 1 || key === ' ') && editable(active) && !(active.tagName === 'INPUT' && active.type === 'checkbox')) {
    fire(active, 'keydown');
    setInputValue(active, String(active.value || '') + (key === ' ' ? ' ' : key));
    fire(active, 'keyup');
    return true;
  }
  if (active) { fire(active, 'keydown'); fire(active, 'keyup'); }
  else fail('NOT_FOCUSABLE', 'no element is focused for key press');
  return true;
}
fail('BAD_FLAG', 'unknown action: ' + a.kind);
})()`

func (m *manager) runAction(ctx context.Context, t *tabState, kind string, ref, selector string, extra map[string]any) (any, error) {
	args, err := resolveActionArgs(t, ref, selector)
	if err != nil {
		if ref == "" && selector == "" && (kind == "type" || kind == "press" || kind == "scroll") {
			args = map[string]any{}
		} else {
			return nil, err
		}
	}
	args["kind"] = kind
	for k, v := range extra {
		args[k] = v
	}
	data, _ := json.Marshal(args)
	expr := strings.Replace(actionJS, "__ARGS__", string(data), 1)
	return m.evalRaw(ctx, t, expr)
}

func (m *manager) evalTab(ctx context.Context, t *tabState, expr string) (map[string]any, error) {
	info := t.cur()
	val, err := m.evalRaw(ctx, t, expr)
	if err != nil {
		return nil, err
	}
	out := map[string]any{"id": t.id, "url": info.URL, "value": val}
	if val == nil {
		out["value"] = nil
	}
	return out, nil
}

func (m *manager) screenshotView(ctx context.Context, id string, info tabView, view *mygo.WebView, rect map[string]float64, out string) (map[string]any, error) {
	type capResult struct {
		png []byte
		err error
	}
	ch := make(chan capResult, 1)
	go func() {
		pngBytes, err := view.CapturePage()
		ch <- capResult{pngBytes, err}
	}()
	var res capResult
	select {
	case res = <-ch:
	case <-ctx.Done():
		return nil, browserErrorf("BROWSER_TIMEOUT", "screenshot timed out")
	}
	if res.err != nil {
		return nil, browserErrorf("BROWSER_ERROR", "could not capture page: %v", res.err)
	}
	if len(res.png) == 0 {
		return nil, browserErrorf("BROWSER_ERROR", "could not capture page: the tab is not showing or has no painted content")
	}
	data := res.png
	if rect != nil {
		img, err := png.Decode(bytes.NewReader(data))
		if err != nil {
			return nil, browserErrorf("BROWSER_ERROR", "could not decode screenshot: %v", err)
		}
		scale := float64(img.Bounds().Dx()) / 800.0
		if val, err := view.Page().EvalContext(ctx, "window.innerWidth"); err == nil {
			if w, ok := val.(float64); ok && w > 0 {
				scale = float64(img.Bounds().Dx()) / w
			}
		}
		x0 := int(rect["x"] * scale)
		y0 := int(rect["y"] * scale)
		x1 := int((rect["x"] + rect["width"]) * scale)
		y1 := int((rect["y"] + rect["height"]) * scale)
		clip := image.Rect(x0, y0, x1, y1).Intersect(img.Bounds())
		if clip.Empty() {
			return nil, browserErrorf("BAD_FLAG", "screenshot rect is outside the page viewport")
		}
		var buf bytes.Buffer
		if err := png.Encode(&buf, img.(interface {
			SubImage(r image.Rectangle) image.Image
		}).SubImage(clip)); err != nil {
			return nil, browserErrorf("BROWSER_ERROR", "could not crop screenshot: %v", err)
		}
		data = buf.Bytes()
	}
	width, height := pngDimensions(data)
	path := strings.TrimSpace(out)
	if path == "" {
		path = filepath.Join(os.TempDir(), fmt.Sprintf("rove-browser-%s-%d.png", id, time.Now().UnixMilli()))
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, browserErrorf("BROWSER_ERROR", "could not create screenshot directory: %v", err)
	}
	if err := os.WriteFile(path, data, 0o644); err != nil {
		return nil, browserErrorf("BROWSER_ERROR", "could not write screenshot: %v", err)
	}
	return map[string]any{"id": id, "url": info.URL, "title": info.Title, "path": path, "width": width, "height": height}, nil
}

func pngDimensions(data []byte) (int, int) {
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil {
		return 0, 0
	}
	return cfg.Width, cfg.Height
}

func resolveURLForFetch(raw, base string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errors.New("fetch requires --url")
	}
	u, err := url.Parse(raw)
	if err != nil {
		return "", fmt.Errorf("invalid fetch URL: %s", raw)
	}
	if !u.IsAbs() {
		if base == "" {
			return "", fmt.Errorf("invalid fetch URL: %s", raw)
		}
		b, err := url.Parse(base)
		if err != nil {
			return "", fmt.Errorf("invalid fetch URL: %s", raw)
		}
		u = b.ResolveReference(u)
	}
	if u.Scheme != "http" && u.Scheme != "https" {
		return "", fmt.Errorf("unsupported URL scheme %q: only http and https are allowed", u.Scheme)
	}
	if u.Host == "" {
		return "", fmt.Errorf("invalid fetch URL: %s", raw)
	}
	if b := bridgeOrigin(); b != "" && canonicalOrigin(u.String()) == b {
		return "", errors.New("cannot open Rove's own bridge origin inside the embedded browser")
	}
	return u.String(), nil
}

func ownerError(tabID string) error {
	return &browserErr{code: "OWNER_HUMAN", msg: fmt.Sprintf("human currently has control of tab %q — ask the user to hand it back or pass --force", tabID)}
}
