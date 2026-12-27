package rich

// A port of rove-core's cards.ts and partial-json.ts: the same fields, limits
// and order, so a card reads alike here and in rove-web.

import (
	"bytes"
	"encoding/json"
	"io"
	"regexp"
	"strings"
)

const (
	maxRows     = 500
	maxSeries   = 6
	maxSteps    = 20
	maxVariants = 3
	maxWidget   = 16000
)

func cardKind(lang string) string {
	name, ok := strings.CutPrefix(lang, "rove-")
	switch name {
	case "chart", "steps", "draft", "diagram", "widget", "location":
		if ok {
			return name
		}
	}
	return ""
}

func pendingCard(lang string) bool {
	for _, k := range []string{"chart", "steps", "draft", "diagram", "widget", "location"} {
		if strings.HasPrefix("rove-"+k, lang) {
			return true
		}
	}
	return false
}

// object keeps the order of its keys: a chart's series follow it.
type object struct {
	keys []string
	vals map[string]any
}

func (o *object) get(k string) any {
	if o == nil {
		return nil
	}
	return o.vals[k]
}

func decode(src string) (any, bool) {
	d := json.NewDecoder(strings.NewReader(src))
	d.UseNumber()
	v, err := value(d)
	if err != nil {
		return nil, false
	}
	if _, err := d.Token(); err != io.EOF {
		return nil, false
	}
	return v, true
}

func value(d *json.Decoder) (any, error) {
	t, err := d.Token()
	if err != nil {
		return nil, err
	}
	switch t {
	case json.Delim('{'):
		o := &object{vals: map[string]any{}}
		for d.More() {
			key, err := d.Token()
			if err != nil {
				return nil, err
			}
			v, err := value(d)
			if err != nil {
				return nil, err
			}
			k, _ := key.(string)
			if _, seen := o.vals[k]; !seen {
				o.keys = append(o.keys, k)
			}
			o.vals[k] = v
		}
		_, err = d.Token()
		return o, err
	case json.Delim('['):
		list := []any{}
		for d.More() {
			v, err := value(d)
			if err != nil {
				return nil, err
			}
			list = append(list, v)
		}
		_, err = d.Token()
		return list, err
	}
	return t, nil
}

var halfEscape = regexp.MustCompile(`\\(u[0-9a-fA-F]{0,3})?$`)

// partial reads JSON that is still being written, up to its last whole value
// or the string it is in the middle of.
func partial(src string) (any, bool) {
	if v, ok := decode(src); ok {
		return v, true
	}
	var stack []byte
	closers := func() string {
		out := bytes.Clone(stack)
		for i, j := 0, len(out)-1; i < j; i, j = i+1, j-1 {
			out[i], out[j] = out[j], out[i]
		}
		return string(out)
	}
	safe, inString, isKey, escaped, prev := "", false, false, false, byte(0)
	top := func() byte {
		if len(stack) == 0 {
			return 0
		}
		return stack[len(stack)-1]
	}
scan:
	for i := 0; i < len(src); i++ {
		ch := src[i]
		if inString {
			switch {
			case escaped:
				escaped = false
			case ch == '\\':
				escaped = true
			case ch == '"':
				inString = false
				if !isKey {
					safe = src[:i+1] + closers()
				}
				prev = ch
			}
			continue
		}
		switch ch {
		case '"':
			inString = true
			isKey = top() == '}' && (prev == '{' || prev == ',')
		case '{', '[':
			stack = append(stack, ch+2)
			safe = src[:i+1] + closers()
		case '}', ']':
			if top() != ch {
				break scan
			}
			stack = stack[:len(stack)-1]
			safe = src[:i+1] + closers()
		case ',':
			safe = src[:i] + closers()
		}
		if !strings.ContainsRune(" \t\r\n", rune(ch)) {
			prev = ch
		}
	}
	if inString && !isKey {
		if v, ok := decode(halfEscape.ReplaceAllString(src, "") + `"` + closers()); ok {
			return v, true
		}
	}
	return decode(safe)
}

var openFence = regexp.MustCompile("\\n\\s*`{1,2}\\s*$")

// cardJSON reads the body of a card's fence.
func cardJSON(body string, open bool) (*object, bool) {
	var v any
	var ok bool
	if open {
		v, ok = partial(openFence.ReplaceAllString(body, ""))
	} else {
		v, ok = decode(body)
	}
	o, isObject := v.(*object)
	return o, ok && isObject
}

func str(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case json.Number:
		return x.String()
	}
	return ""
}

func objects(v any) []*object {
	list, _ := v.([]any)
	var out []*object
	for _, item := range list {
		if o, ok := item.(*object); ok {
			out = append(out, o)
		}
	}
	return out
}

type chartRow struct {
	x      string
	values []*float64
}

type chartData struct {
	title, x, unit       string
	bar                  bool
	series               []string
	rows                 []chartRow
	moreRows, moreSeries int
}

func readChart(o *object) *chartData {
	all := objects(o.get("rows"))
	rows := all[:min(len(all), maxRows)]
	if len(rows) == 0 || len(rows[0].keys) == 0 {
		return nil
	}
	c := &chartData{title: str(o.get("title")), unit: str(o.get("unit")), bar: o.get("type") == "bar", moreRows: len(all) - len(rows)}
	c.x, _ = o.get("x").(string)
	if _, ok := rows[0].vals[c.x]; !ok {
		c.x = rows[0].keys[0]
	}
	named := map[string]bool{}
	for _, row := range rows {
		for _, key := range row.keys {
			if _, num := row.vals[key].(json.Number); key == c.x || !num || named[key] {
				continue
			}
			named[key] = true
			if len(named) <= maxSeries {
				c.series = append(c.series, key)
			}
		}
	}
	if len(c.series) == 0 {
		return nil
	}
	c.moreSeries = len(named) - len(c.series)
	for _, row := range rows {
		r := chartRow{x: str(row.vals[c.x])}
		for _, key := range c.series {
			var p *float64
			if n, ok := row.vals[key].(json.Number); ok {
				if f, err := n.Float64(); err == nil {
					p = &f
				}
			}
			r.values = append(r.values, p)
		}
		c.rows = append(c.rows, r)
	}
	return c
}

type textBox struct{ title, text string }

type stepsData struct {
	title string
	steps []textBox
	more  int
}

func readBox(o *object) (textBox, bool) {
	b := textBox{str(o.get("title")), str(o.get("text"))}
	return b, b.title != "" || b.text != ""
}

func boxes(list []*object) []textBox {
	var out []textBox
	for _, o := range list {
		if b, ok := readBox(o); ok {
			out = append(out, b)
		}
	}
	return out
}

func readSteps(o *object) *stepsData {
	all := objects(o.get("steps"))
	steps := boxes(all[:min(len(all), maxSteps)])
	if len(steps) == 0 {
		return nil
	}
	return &stepsData{str(o.get("title")), steps, len(all) - min(len(all), maxSteps)}
}

type variant struct{ label, subject, text string }

type draftData struct {
	title    string
	variants []variant
	via, to  string
	more     int
}

func readDraft(o *object) *draftData {
	all := objects(o.get("variants"))
	d := &draftData{title: str(o.get("title")), more: len(all) - min(len(all), maxVariants)}
	for _, v := range all[:min(len(all), maxVariants)] {
		if text := str(v.get("text")); text != "" {
			d.variants = append(d.variants, variant{str(v.get("label")), str(v.get("subject")), text})
		}
	}
	if len(d.variants) == 0 {
		return nil
	}
	if send, ok := o.get("send").(*object); ok {
		via, to := str(send.get("via")), str(send.get("to"))
		if (via == "lark" || via == "weixin" || via == "github") && to != "" {
			d.via, d.to = via, to
		}
	}
	return d
}

// layer is one box, or a group of small items side by side.
type layer struct {
	box   textBox
	items []textBox
}

type diagramData struct {
	title  string
	arrows bool
	layers []layer
}

func readDiagram(o *object) *diagramData {
	d := &diagramData{title: str(o.get("title")), arrows: o.get("arrows") != false}
	for _, l := range objects(o.get("layers")) {
		if _, group := l.get("items").([]any); group {
			if items := boxes(objects(l.get("items"))); len(items) > 0 {
				d.layers = append(d.layers, layer{items: items})
			}
		} else if b, ok := readBox(l); ok {
			d.layers = append(d.layers, layer{box: b})
		}
	}
	if len(d.layers) == 0 {
		return nil
	}
	return d
}

var widgetTag = regexp.MustCompile(`<rove-[a-z]+[\s>]`)

func widgetSource(body string, open bool) string {
	if open {
		body = openFence.ReplaceAllString(body, "")
	}
	if len(body) > maxWidget || !widgetTag.MatchString(body) {
		return ""
	}
	return body
}

// problem says why a finished card could not be read.
func problem(kind, body string) (why, field string) {
	if kind == "widget" {
		if len(body) > maxWidget {
			return "long", ""
		}
		return "blocks", ""
	}
	o, ok := cardJSON(body, false)
	if !ok || kind == "location" {
		return "json", ""
	}
	field = map[string]string{"chart": "rows", "steps": "steps", "draft": "variants", "diagram": "layers"}[kind]
	list, isList := o.get(field).([]any)
	switch {
	case !isList:
		return "missing", field
	case len(list) > 0:
		return "unusable", field
	}
	return "empty", field
}
