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
	if !m.tabAlive(t) {
		return browserErrorf("BROWSER_ERROR", "tab is closed")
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
	if tv := t.cur(); tv.Problem != "" {
		return browserErrorf("BROWSER_ERROR", "%s", tv.Problem)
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
	if m.uiLoopActive() {
		time.AfterFunc(1800*time.Millisecond, func() {
			m.postUI(func() {
				if t.cur().ActionAt == at {
					m.updateTab(t, func(tv *tabView) {
						tv.Action = ""
						tv.ActionAt = 0
					})
				}
			})
		})
	}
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
  if (!active) fail('NOT_FOCUSABLE', 'no element is focused for key press');
  const rawKey = String(a.key);
  const key = rawKey === 'Space' || rawKey === 'Spacebar' ? ' ' : rawKey;
  const code = key === ' ' ? 'Space' : (key.length === 1 && /[a-zA-Z]/.test(key) ? 'Key' + key.toUpperCase() : (key.length === 1 ? '' : key));
  const keyInit = { key: key, code: code, bubbles: true, cancelable: true };
  const fire = (target, type) => target.dispatchEvent(new KeyboardEvent(type, keyInit));
  const textValue = (el) => (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') ? String(el.value || '') : String(el.textContent || '');
  const writeText = (el, next) => {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') { setInputValue(el, next); return; }
    el.textContent = next;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const isButtonish = (el) => el && (el.tagName === 'BUTTON' || el.tagName === 'A' || el.getAttribute('role') === 'button' || el.getAttribute('role') === 'checkbox' || el.type === 'checkbox' || el.type === 'radio');
  if (key === 'Enter') {
    const allowed = fire(active, 'keydown');
    if (allowed) {
      if (active.tagName === 'INPUT' && active.form) {
        if (active.form.requestSubmit) active.form.requestSubmit(); else active.form.submit();
      } else if (isButtonish(active)) {
        active.click();
      }
    }
    fire(active, 'keyup');
    return true;
  }
  if (key === ' ') {
    if (isButtonish(active)) {
      if (fire(active, 'keydown')) active.click();
      fire(active, 'keyup');
      return true;
    }
    if (editable(active)) {
      if (fire(active, 'keydown')) writeText(active, textValue(active) + ' ');
      fire(active, 'keyup');
      return true;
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
    const val = textValue(active);
    writeText(active, key === 'Backspace' ? val.slice(0, -1) : val.slice(1));
    return true;
  }
  if (key.length === 1 && editable(active) && !(active.tagName === 'INPUT' && active.type === 'checkbox')) {
    if (fire(active, 'keydown')) writeText(active, textValue(active) + key);
    fire(active, 'keyup');
    return true;
  }
  fire(active, 'keydown');
  fire(active, 'keyup');
  return true;
}
fail('BAD_FLAG', 'unknown action: ' + a.kind);
})()`

func buildActionExpr(t *tabState, kind, ref, selector string, extra map[string]any) (string, error) {
	args, err := resolveActionArgs(t, ref, selector)
	if err != nil {
		if ref == "" && selector == "" && (kind == "type" || kind == "press" || kind == "scroll") {
			args = map[string]any{}
		} else {
			return "", err
		}
	}
	args["kind"] = kind
	for k, v := range extra {
		args[k] = v
	}
	data, _ := json.Marshal(args)
	return strings.Replace(actionJS, "__ARGS__", string(data), 1), nil
}

func evalViewExpr(ctx context.Context, view *mygo.WebView, expr string) (any, error) {
	if view == nil || view.IsDestroyed() {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view; open the browser panel and load the tab first")
	}
	val, err := view.Page().EvalContext(ctx, expr)
	if err != nil {
		return nil, mapEvalError(err)
	}
	return val, nil
}

type evalPrep struct {
	id   string
	info tabView
	view *mygo.WebView
}

func (m *manager) evalInTab(ctx context.Context, t *tabState, expr string) (map[string]any, error) {
	prepAny, err := m.uiDo(ctx, func() (any, error) {
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		return evalPrep{id: t.id, info: t.cur(), view: t.view}, nil
	})
	if err != nil {
		return nil, err
	}
	prep := prepAny.(evalPrep)
	if prep.view == nil || prep.view.IsDestroyed() {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view; open the browser panel and load the tab first")
	}
	val, err := prep.view.Page().EvalContext(ctx, expr)
	if err != nil {
		msg := strings.TrimPrefix(err.Error(), "mygo: javascript error: ")
		return nil, browserErrorf("EVAL_ERROR", "%s", msg)
	}
	return map[string]any{"id": prep.id, "url": prep.info.URL, "value": val}, nil
}

func captureViewPNG(ctx context.Context, view *mygo.WebView) ([]byte, error) {
	if view == nil || view.IsDestroyed() {
		return nil, browserErrorf("BROWSER_UNAVAILABLE", "the tab has no live web view; open the browser panel and load the tab first")
	}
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
	return res.png, nil
}

func cropPNG(data []byte, rect map[string]float64, viewportWidth float64) ([]byte, error) {
	if viewportWidth <= 0 {
		return nil, browserErrorf("BROWSER_ERROR", "could not read viewport width for crop")
	}
	img, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return nil, browserErrorf("BROWSER_ERROR", "could not decode screenshot: %v", err)
	}
	scale := float64(img.Bounds().Dx()) / viewportWidth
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
	return buf.Bytes(), nil
}

func (m *manager) screenshotView(ctx context.Context, id string, info tabView, view *mygo.WebView, rect map[string]float64, out string) (map[string]any, error) {
	data, err := captureViewPNG(ctx, view)
	if err != nil {
		return nil, err
	}
	if rect != nil {
		val, err := view.Page().EvalContext(ctx, "window.innerWidth")
		if err != nil {
			return nil, browserErrorf("BROWSER_ERROR", "could not read viewport width for crop: %v", err)
		}
		w, ok := val.(float64)
		if !ok {
			return nil, browserErrorf("BROWSER_ERROR", "could not read viewport width for crop")
		}
		data, err = cropPNG(data, rect, w)
		if err != nil {
			return nil, err
		}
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
