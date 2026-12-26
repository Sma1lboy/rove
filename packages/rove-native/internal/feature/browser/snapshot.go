package browser

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"

	"github.com/egoist/mygo"
)

const snapshotJS = `(() => {
const o = __ROVE_OPTS__;
const store = window.__roveBrowser || (window.__roveBrowser = {refs: new Map(), els: new Map(), next: 0});
const fail = (code, msg) => { throw new Error(code + ': ' + msg) };
const clip = (t, m) => { t = String(t == null ? '' : t).replace(/\s+/g, ' ').trim(); if (m == null) m = 120; return t.length > m ? t.slice(0, m - 1) + '…' : t };
const INTERACTIVE = new Set(['button','link','textbox','searchbox','combobox','listbox','option','checkbox','radio','switch','slider','spinbutton','tab','menuitem','menuitemcheckbox','menuitemradio','treeitem','gridcell','summary']);
const LANDMARK = new Set(['RootWebArea','heading','main','navigation','banner','contentinfo','complementary','form','region','dialog','alertdialog','alert','status','article','list','listitem','table','row','cell','columnheader','rowheader','img','StaticText','paragraph','blockquote','code']);
const SKIP = new Set(['script','style','noscript','template','head','meta','link','svg','canvas']);
const TEXT_OWNED = new Set(['button','link','heading','option','summary','tab','menuitem','img','textbox','searchbox','combobox','listbox','checkbox','radio','switch','slider','spinbutton']);
const roleOf = (el) => {
  const r = (el.getAttribute('role') || '').trim().split(/\s+/)[0];
  if (r) return r;
  const tag = el.tagName.toLowerCase();
  if (tag === 'a') return el.hasAttribute('href') ? 'link' : 'generic';
  if (tag === 'button') return 'button';
  if (tag === 'summary') return 'summary';
  if (tag === 'input') {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (t === 'hidden') return 'none';
    if (['button','submit','reset','image','file'].includes(t)) return 'button';
    if (t === 'checkbox') return 'checkbox';
    if (t === 'radio') return 'radio';
    if (t === 'range') return 'slider';
    if (t === 'number') return 'spinbutton';
    if (t === 'search') return 'searchbox';
    return 'textbox';
  }
  if (tag === 'textarea') return 'textbox';
  if (tag === 'select') return el.multiple ? 'listbox' : 'combobox';
  if (tag === 'option') return 'option';
  if (/^h[1-6]$/.test(tag)) return 'heading';
  if (tag === 'img') return el.hasAttribute('alt') ? 'img' : 'presentation';
  if (tag === 'iframe') return 'iframe';
  if (tag === 'nav') return 'navigation';
  if (tag === 'main') return 'main';
  if (tag === 'header') return 'banner';
  if (tag === 'footer') return 'contentinfo';
  if (tag === 'aside') return 'complementary';
  if (tag === 'form') return 'form';
  if (tag === 'dialog') return 'dialog';
  if (tag === 'ul' || tag === 'ol') return 'list';
  if (tag === 'li') return 'listitem';
  if (tag === 'table') return 'table';
  if (tag === 'tr') return 'row';
  if (tag === 'th') return el.getAttribute('scope') === 'row' ? 'rowheader' : 'columnheader';
  if (tag === 'td') return 'cell';
  if (tag === 'article') return 'article';
  if (tag === 'p') return 'paragraph';
  if (tag === 'blockquote') return 'blockquote';
  if (tag === 'code' || tag === 'pre') return 'code';
  return 'generic';
};
const visible = (el) => {
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  if (el.getAttribute('aria-hidden') === 'true' || el.hidden) return false;
  return true;
};
const nameOf = (el, role) => {
  const aria = el.getAttribute('aria-label');
  if (aria) return clip(aria);
  const lb = el.getAttribute('aria-labelledby');
  if (lb) {
    const txt = lb.split(/\s+/).map((id) => { const n = document.getElementById(id); return n ? n.textContent : '' }).join(' ');
    if (txt.trim()) return clip(txt);
  }
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    const labels = el.labels ? Array.from(el.labels).map((l) => l.textContent).join(' ') : '';
    if (labels.trim()) return clip(labels);
    if (tag === 'input') {
      const t = (el.getAttribute('type') || 'text').toLowerCase();
      if (t === 'button' || t === 'submit' || t === 'reset') return clip(el.value || el.getAttribute('title') || t);
      if (t === 'file') return clip(el.getAttribute('title') || 'Choose File');
    }
    return clip(el.getAttribute('placeholder') || el.getAttribute('title') || el.getAttribute('name') || '');
  }
  if (tag === 'img') return clip(el.getAttribute('alt') || '');
  if (tag === 'iframe') return clip(el.getAttribute('title') || el.getAttribute('src') || '');
  if (TEXT_OWNED.has(role) || role === 'cell' || role === 'columnheader' || role === 'rowheader') {
    const text = el.textContent || '';
    if (text.trim()) return clip(text);
  }
  return clip(el.getAttribute('title') || el.getAttribute('alt') || '');
};
const valueOf = (el, role) => {
  const tag = el.tagName.toLowerCase();
  if (tag === 'input') {
    const t = (el.getAttribute('type') || 'text').toLowerCase();
    if (['checkbox','radio','button','submit','reset','file','image','hidden'].includes(t)) return '';
    if (t === 'password') return '';
    return clip(el.value, 80);
  }
  if (tag === 'textarea') return clip(el.value, 80);
  if (tag === 'select') {
    const opt = el.options[el.selectedIndex];
    return opt ? clip(opt.textContent, 80) : '';
  }
  if (el.isContentEditable) return clip(el.textContent, 80);
  return '';
};
let rootEl = document.body;
if (o.rootId != null) {
  rootEl = store.refs.get(o.rootId);
  if (!rootEl) fail('STALE_REF', 'unknown snapshot ref — run snap again');
  if (!rootEl.isConnected) fail('NOT_FOUND', 'snapshot root is no longer attached');
}
store.refs.clear(); store.els.clear(); store.next = 0;
const refFor = (el) => {
  let id = store.els.get(el);
  if (id === undefined) { id = ++store.next; store.els.set(el, id); store.refs.set(id, el); }
  return id;
};
const out = []; let total = 0; let truncated = false; const max = o.maxNodes;
const push = (id, role, name, value, depth, interactive, extra) => {
  total += 1;
  if (out.length >= max) { truncated = true; return; }
  const n = {id: id, role: role, name: name, value: value, depth: depth, interactive: interactive};
  if (extra) Object.assign(n, extra);
  out.push(n);
};
const walk = (node, depth, insideInteractive, skipText) => {
  if (node.nodeType === 3) {
    if (o.interactive || insideInteractive || skipText) return;
    const text = clip(node.nodeValue);
    if (!text) return;
    push(null, 'StaticText', text, '', depth, false, null);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node;
  const tag = el.tagName.toLowerCase();
  if (SKIP.has(tag)) return;
  if (!visible(el)) return;
  const role = roleOf(el);
  if (role === 'none' || role === 'presentation') {
    for (const c of el.childNodes) walk(c, depth, insideInteractive, skipText);
    return;
  }
  const name = nameOf(el, role);
  const value = valueOf(el, role);
  const interactive = INTERACTIVE.has(role) || (el.isContentEditable === true) || (el.hasAttribute('tabindex') && !el.disabled && el.tabIndex >= 0);
  let keep = false;
  if (o.interactive) keep = interactive;
  else if (interactive) keep = true;
  else if (role === 'StaticText') keep = name.length > 0;
  else if (role === 'generic') keep = false;
  else if (LANDMARK.has(role)) keep = name.length > 0 || value.length > 0 || role === 'form' || role === 'dialog' || role === 'paragraph' || role === 'list' || role === 'listitem' || role === 'table' || role === 'row' || role === 'cell' || role === 'code' || role === 'blockquote' || role === 'article' || role === 'region';
  else keep = name.length > 0;
  if (o.interactive && role === 'textbox' && el.isContentEditable && !interactive) keep = false;
  let nextDepth = depth;
  if (keep) {
    const extra = {};
    if (role === 'checkbox' || role === 'radio' || role === 'switch') {
      const chk = el.checked === true || el.getAttribute('aria-checked') === 'true';
      const mixed = el.indeterminate === true || el.getAttribute('aria-checked') === 'mixed';
      if (mixed) extra.checked = 'mixed'; else if (chk) extra.checked = true;
    }
    if (el.disabled === true || el.getAttribute('aria-disabled') === 'true') extra.disabled = true;
    const exp = el.getAttribute('aria-expanded');
    if (exp === 'true' || exp === 'false') extra.expanded = exp === 'true';
    else if (tag === 'details') extra.expanded = el.open === true;
    if (el.getAttribute('aria-selected') === 'true' || (tag === 'option' && el.selected)) extra.selected = true;
    if (document.activeElement === el) extra.focused = true;
    if (el.required === true || el.getAttribute('aria-required') === 'true') extra.required = true;
    if (role === 'heading') { const m = /^h([1-6])$/.exec(tag); if (m) extra.level = Number(m[1]); const lv = el.getAttribute('aria-level'); if (lv) extra.level = Number(lv); }
    const id = (role === 'StaticText') ? null : refFor(el);
    push(id, role, name, value, depth, interactive, extra);
    nextDepth = depth + 1;
  }
  if (tag === 'iframe') {
    const src = el.getAttribute('src') || '';
    let doc = null;
    try { doc = el.contentDocument; } catch (e) { fail('UNSUPPORTED', 'cross-origin iframe ' + (src || el.src)); }
    let cross = false;
    try { if (src && !src.startsWith('about:') && !src.startsWith('javascript:')) { const u = new URL(el.src, location.href); cross = u.origin !== location.origin; } } catch (e) {}
    if (!doc && cross) fail('UNSUPPORTED', 'cross-origin iframe ' + (src || el.src));
    if (doc && doc.body) { for (const c of doc.body.childNodes) walk(c, nextDepth, insideInteractive || interactive, false); }
    return;
  }
  const childSkipText = skipText || TEXT_OWNED.has(role) || (interactive && (tag === 'button' || tag === 'a'));
  const shadow = el.shadowRoot;
  if (shadow) { for (const c of shadow.childNodes) walk(c, nextDepth, insideInteractive || interactive, childSkipText); }
  for (const c of el.childNodes) walk(c, nextDepth, insideInteractive || interactive, childSkipText);
};
walk(rootEl, 0, false, false);
return {nodes: out, totalNodes: total, truncated: truncated};
})()`

type rawSnapNode struct {
	ID          *int   `json:"id"`
	Role        string `json:"role"`
	Name        string `json:"name"`
	Value       string `json:"value"`
	Depth       int    `json:"depth"`
	Interactive bool   `json:"interactive"`
	Checked     any    `json:"checked"`
	Disabled    bool   `json:"disabled"`
	Expanded    *bool  `json:"expanded"`
	Selected    bool   `json:"selected"`
	Focused     bool   `json:"focused"`
	Required    bool   `json:"required"`
	Level       *int   `json:"level"`
}

type SnapshotNode struct {
	Ref         string `json:"ref"`
	Role        string `json:"role"`
	Name        string `json:"name"`
	Depth       int    `json:"depth"`
	Interactive bool   `json:"interactive"`
	Value       string `json:"value,omitempty"`
	Checked     any    `json:"checked,omitempty"`
	Disabled    bool   `json:"disabled,omitempty"`
	Expanded    *bool  `json:"expanded,omitempty"`
	Selected    bool   `json:"selected,omitempty"`
	Focused     bool   `json:"focused,omitempty"`
	Required    bool   `json:"required,omitempty"`
	Level       *int   `json:"level,omitempty"`
}

type SnapshotResult struct {
	ID          string         `json:"id"`
	URL         string         `json:"url"`
	Title       string         `json:"title"`
	Interactive bool           `json:"interactive"`
	Root        string         `json:"root,omitempty"`
	Count       int            `json:"count"`
	TotalNodes  int            `json:"totalNodes"`
	Truncated   bool           `json:"truncated"`
	Text        string         `json:"text"`
	Nodes       []SnapshotNode `json:"nodes"`
}

func clipText(s string, max int) string {
	s = strings.Join(strings.Fields(s), " ")
	if len([]rune(s)) > max {
		r := []rune(s)
		return string(r[:max-1]) + "…"
	}
	return s
}

func formatSnapshotLine(n SnapshotNode) string {
	depth := n.Depth
	if depth > 10 {
		depth = 10
	}
	parts := []string{strings.Repeat("  ", depth) + n.Ref + " [" + n.Role + "]"}
	if n.Name != "" {
		parts = append(parts, fmt.Sprintf("%q", clipText(n.Name, 120)))
	}
	if n.Value != "" {
		parts = append(parts, "value="+fmt.Sprintf("%q", clipText(n.Value, 80)))
	}
	if n.Level != nil {
		parts = append(parts, fmt.Sprintf("level=%d", *n.Level))
	}
	if v, ok := n.Checked.(bool); ok && v {
		parts = append(parts, "checked")
	} else if v, ok := n.Checked.(string); ok && v == "mixed" {
		parts = append(parts, "checked=mixed")
	}
	if n.Disabled {
		parts = append(parts, "disabled")
	}
	if n.Expanded != nil {
		if *n.Expanded {
			parts = append(parts, "expanded")
		} else {
			parts = append(parts, "collapsed")
		}
	}
	if n.Selected {
		parts = append(parts, "selected")
	}
	if n.Focused {
		parts = append(parts, "focused")
	}
	if n.Required {
		parts = append(parts, "required")
	}
	return strings.Join(parts, " ")
}

func buildSnapshot(id string, interactive bool, root string, raw []rawSnapNode, total int, truncated bool) (SnapshotResult, map[string]int) {
	nodes := make([]SnapshotNode, 0, len(raw))
	refs := map[string]int{}
	for i, r := range raw {
		ref := fmt.Sprintf("@e%d", i+1)
		if r.ID != nil {
			refs[ref] = *r.ID
		}
		n := SnapshotNode{
			Ref: ref, Role: r.Role, Name: r.Name, Depth: r.Depth, Interactive: r.Interactive,
			Disabled: r.Disabled, Expanded: r.Expanded, Selected: r.Selected, Focused: r.Focused,
			Required: r.Required, Level: r.Level,
		}
		if r.Value != "" && r.Value != r.Name {
			n.Value = r.Value
		}
		if v, ok := r.Checked.(bool); ok && v {
			n.Checked = true
		} else if v, ok := r.Checked.(string); ok && v == "mixed" {
			n.Checked = "mixed"
		}
		nodes = append(nodes, n)
	}
	lines := make([]string, 0, len(nodes))
	for _, n := range nodes {
		lines = append(lines, formatSnapshotLine(n))
	}
	res := SnapshotResult{
		ID: id, Interactive: interactive, Root: root, Count: len(nodes),
		TotalNodes: total, Truncated: truncated, Text: strings.Join(lines, "\n"), Nodes: nodes,
	}
	if res.TotalNodes < res.Count {
		res.TotalNodes = res.Count
	}
	return res, refs
}

type snapPrep struct {
	id          string
	info        tabView
	view        *mygo.WebView
	rootID      int
	interactive bool
	root        string
	maxNodes    int
}

func (m *manager) snapshot(ctx context.Context, t *tabState, interactive bool, root string, maxNodes int) (SnapshotResult, error) {
	if maxNodes <= 0 {
		maxNodes = 250
	}
	if maxNodes > 1000 {
		maxNodes = 1000
	}
	prepAny, err := m.uiDo(ctx, func() (any, error) {
		if err := m.ensureViewMain(t); err != nil {
			return nil, err
		}
		rootID := -1
		if root != "" {
			id, ok := t.refs[root]
			if !ok {
				return nil, browserErrorf("STALE_REF", "unknown snapshot ref %q — run snap first to obtain current @eN refs", root)
			}
			rootID = id
		}
		return snapPrep{id: t.id, info: t.cur(), view: t.view, rootID: rootID, interactive: interactive, root: root, maxNodes: maxNodes}, nil
	})
	if err != nil {
		return SnapshotResult{}, err
	}
	prep := prepAny.(snapPrep)
	opts := map[string]any{"interactive": prep.interactive, "maxNodes": prep.maxNodes, "rootId": nil}
	if prep.rootID >= 0 {
		opts["rootId"] = prep.rootID
	}
	optsJSON, _ := json.Marshal(opts)
	expr := strings.Replace(snapshotJS, "__ROVE_OPTS__", string(optsJSON), 1)
	val, err := evalViewExpr(ctx, prep.view, expr)
	if err != nil {
		return SnapshotResult{}, err
	}
	var raw struct {
		Nodes      []rawSnapNode `json:"nodes"`
		TotalNodes int           `json:"totalNodes"`
		Truncated  bool          `json:"truncated"`
	}
	data, err := json.Marshal(val)
	if err != nil {
		return SnapshotResult{}, browserErrorf("BROWSER_ERROR", "bad snapshot result: %v", err)
	}
	if err := json.Unmarshal(data, &raw); err != nil {
		return SnapshotResult{}, browserErrorf("BROWSER_ERROR", "bad snapshot result: %v", err)
	}
	res, refs := buildSnapshot(prep.id, prep.interactive, prep.root, raw.Nodes, raw.TotalNodes, raw.Truncated)
	res.URL = prep.info.URL
	res.Title = prep.info.Title
	if err := m.uiRun(ctx, func() error {
		if m.tabAlive(t) {
			t.refs = refs
		}
		return nil
	}); err != nil {
		return SnapshotResult{}, err
	}
	return res, nil
}
