package chat

import (
	"context"
	"encoding/json"
	"fmt"
	"math"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"

	"rove-native/internal/i18n"
)

func cardLang(lang string) string {
	name := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(lang)), "rove-")
	switch name {
	case "chart", "steps", "draft", "diagram", "widget", "location":
		return name
	}
	return ""
}

func (m *Model) cardView(b *markdown.CodeBlockView, kind string) {
	ui.Show(func() bool { return b.Open() }, func() {
		m.cardFrame(kind, "", func() {
			ui.Row().Style(s.Width(s.Fill), s.Height(72), s.Gap(8), s.Align(s.Center), s.Justify(s.Center)).Children(func() {
				ui.Spinner()
			})
		})
	}, func() {
		body := b.Code()
		if !m.cardBody(kind, body) {
			m.plainCode(b)
			ui.Text(i18n.T("chat.cardInvalid")).Style(
				s.FontSize(metaSize(m.app)), s.Padding(2, 2),
				s.TextColor(func() s.Color { return m.app.Palette.Get().Muted }),
			)
		}
	})
}

func (m *Model) cardFrame(kind, title string, children func()) {
	app := m.app
	ui.Column().Key("chat-card:"+kind).Style(
		s.Width(s.Fill), s.Padding(12), s.Gap(8), s.Radius(12), s.MarginBottom(8),
		s.Background(func() s.Color { return app.Palette.Get().Inset }),
		s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
	).Children(func() {
		if title != "" {
			ui.Text(title).Style(
				s.FontSize(bodySize(app)), s.FontWeight(s.Semibold), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		children()
	})
}

func (m *Model) cardBody(kind, body string) bool {
	switch kind {
	case "chart":
		return m.chartCard(body)
	case "diagram":
		return m.diagramCard(body)
	case "steps":
		return m.stepsCard(body)
	case "draft":
		return m.draftCard(body)
	case "widget":
		return m.widgetCard(body)
	case "location":
		return m.locationCard(body)
	}
	return false
}

func decodeObject(body string) (map[string]json.RawMessage, bool) {
	var obj map[string]json.RawMessage
	if json.Unmarshal([]byte(body), &obj) != nil || obj == nil {
		return nil, false
	}
	return obj, true
}

func jsonString(raw json.RawMessage) string {
	var v any
	if json.Unmarshal(raw, &v) != nil {
		return ""
	}
	switch x := v.(type) {
	case string:
		return x
	case float64:
		if x == math.Trunc(x) {
			return strconv.FormatInt(int64(x), 10)
		}
		return strconv.FormatFloat(x, 'f', -1, 64)
	}
	return ""
}

func jsonBool(raw json.RawMessage, fallback bool) bool {
	var v bool
	if json.Unmarshal(raw, &v) == nil {
		return v
	}
	return fallback
}

type cardChartRow struct {
	x      string
	values []*float64
}

func (m *Model) chartCard(body string) bool {
	obj, ok := decodeObject(body)
	if !ok {
		return false
	}
	rawRows, ok := obj["rows"]
	if !ok {
		return false
	}
	var rowsRaw []json.RawMessage
	if json.Unmarshal(rawRows, &rowsRaw) != nil || len(rowsRaw) == 0 {
		return false
	}
	var maps []map[string]any
	for _, r := range rowsRaw {
		var row map[string]any
		if json.Unmarshal(r, &row) == nil {
			maps = append(maps, row)
		}
	}
	if len(maps) == 0 {
		return false
	}
	xKey := jsonString(obj["x"])
	if xKey == "" {
		keys := make([]string, 0, len(maps[0]))
		for k := range maps[0] {
			keys = append(keys, k)
		}
		sort.Strings(keys)
		if len(keys) > 0 {
			xKey = keys[0]
		}
	}
	seriesSet := map[string]bool{}
	for _, row := range maps {
		for k, v := range row {
			if k == xKey {
				continue
			}
			if _, isNum := v.(float64); isNum {
				seriesSet[k] = true
			}
		}
	}
	series := make([]string, 0, len(seriesSet))
	for k := range seriesSet {
		series = append(series, k)
	}
	sort.Strings(series)
	if len(series) == 0 {
		return false
	}
	moreSeries := max(0, len(series)-6)
	if len(series) > 6 {
		series = series[:6]
	}
	moreRows := max(0, len(maps)-500)
	if len(maps) > 500 {
		maps = maps[:500]
	}
	rows := make([]cardChartRow, 0, len(maps))
	for _, row := range maps {
		cr := cardChartRow{x: fmt.Sprint(row[xKey])}
		if row[xKey] == nil {
			cr.x = ""
		}
		for _, name := range series {
			if v, ok := row[name].(float64); ok && !math.IsNaN(v) && !math.IsInf(v, 0) {
				val := v
				cr.values = append(cr.values, &val)
			} else {
				cr.values = append(cr.values, nil)
			}
		}
		rows = append(rows, cr)
	}
	title := jsonString(obj["title"])
	chartType := jsonString(obj["type"])
	if chartType != "bar" {
		chartType = "line"
	}
	unit := jsonString(obj["unit"])
	m.cardFrame("chart", title, func() {
		app := m.app
		ui.Box().Style(s.Width(s.Fill), s.Height(180)).Draw(func(p *ui.Painter, r ui.Rect) {
			pal := app.Palette.Peek()
			lo, hi := 0.0, 0.0
			for _, row := range rows {
				for _, v := range row.values {
					if v != nil {
						lo = math.Min(lo, *v)
						hi = math.Max(hi, *v)
					}
				}
			}
			if hi == lo {
				hi = lo + 1
			}
			yOf := func(v float64) float32 {
				return r.Y + r.H - float32((v-lo)/(hi-lo))*r.H
			}
			for i := 0; i <= 4; i++ {
				y := r.Y + r.H*float32(i)/4
				p.Fill(ui.Rect{X: r.X, Y: y, W: r.W, H: 1}, pal.Line, 0)
			}
			zero := yOf(0)
			p.Fill(ui.Rect{X: r.X, Y: zero, W: r.W, H: 1}, pal.LineActive, 0)
			colors := []s.Color{pal.Accent, pal.Info, pal.Success, pal.Warning, pal.Merged, pal.Error}
			if chartType == "bar" {
				band := r.W / float32(max(1, len(rows)))
				bw := band * 0.7 / float32(max(1, len(series)))
				for si := range series {
					color := colors[si%len(colors)]
					for ri, row := range rows {
						if si >= len(row.values) || row.values[si] == nil {
							continue
						}
						v := *row.values[si]
						y1 := yOf(v)
						y0 := zero
						if y1 > y0 {
							y0, y1 = y1, y0
						}
						x := r.X + float32(ri)*band + band*0.15 + float32(si)*bw
						p.Fill(ui.Rect{X: x, Y: y1, W: max(1, bw-1), H: max(1, y0-y1)}, color, 1)
					}
				}
			} else {
				for si := range series {
					color := colors[si%len(colors)]
					var prevX, prevY float32
					has := false
					band := r.W / float32(max(1, len(rows)))
					for ri, row := range rows {
						if si >= len(row.values) || row.values[si] == nil {
							has = false
							continue
						}
						x := r.X + (float32(ri)+0.5)*band
						y := yOf(*row.values[si])
						if has {
							steps := int(math.Max(1, math.Abs(float64(y-prevY))))
							for k := 0; k < steps; k++ {
								t := float32(k) / float32(steps)
								cx := prevX + (x-prevX)*t
								cy := prevY + (y-prevY)*t
								p.Fill(ui.Rect{X: cx, Y: cy, W: 2, H: 2}, color, 1)
							}
						}
						p.Fill(ui.Rect{X: x - 1.5, Y: y - 1.5, W: 3, H: 3}, color, 1.5)
						prevX, prevY, has = x, y, true
					}
				}
			}
		})
		ui.Row().Style(s.Width(s.Fill), s.Gap(10), s.Wrap(true), s.Align(s.Center)).Children(func() {
			pal := app.Palette.Get()
			colors := []s.Color{pal.Accent, pal.Info, pal.Success, pal.Warning, pal.Merged, pal.Error}
			for i, name := range series {
				label := name
				if unit != "" {
					label += " (" + unit + ")"
				}
				ui.Row().Style(s.Gap(4), s.Align(s.Center)).Children(func() {
					ui.Box().Style(s.Width(8), s.Height(8), s.Radius(4), s.Background(colors[i%len(colors)]))
					ui.Text(label).Style(
						s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				})
			}
		})
		if len(rows) > 0 {
			labels := []string{}
			for i, row := range rows {
				if len(rows) <= 8 || i == 0 || i == len(rows)-1 || i == len(rows)/2 {
					labels = append(labels, row.x)
				}
			}
			ui.Text(strings.Join(labels, " · ")).Style(
				s.FontSize(metaSize(app)), s.SingleLine(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		if moreRows > 0 || moreSeries > 0 {
			note := fmt.Sprintf("+%d", moreRows+moreSeries)
			if moreRows > 0 {
				note = fmt.Sprintf(i18n.T("chat.cardMoreVersions"), moreRows)
			}
			ui.Text(note).Style(s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }))
		}
	})
	return true
}

type cardBox struct {
	title string
	text  string
}

func readCardBox(raw json.RawMessage) (cardBox, bool) {
	obj, ok := decodeObject(string(raw))
	if !ok {
		return cardBox{}, false
	}
	box := cardBox{title: jsonString(obj["title"]), text: jsonString(obj["text"])}
	return box, box.title != "" || box.text != ""
}

func (m *Model) diagramCard(body string) bool {
	obj, ok := decodeObject(body)
	if !ok {
		return false
	}
	var layersRaw []json.RawMessage
	if json.Unmarshal(obj["layers"], &layersRaw) != nil || len(layersRaw) == 0 {
		return false
	}
	arrows := jsonBool(obj["arrows"], true)
	type layerData struct {
		box   cardBox
		items []cardBox
	}
	var layers []layerData
	for _, raw := range layersRaw {
		lo, ok := decodeObject(string(raw))
		if !ok {
			continue
		}
		if itemsRaw, ok := lo["items"]; ok {
			var items []json.RawMessage
			if json.Unmarshal(itemsRaw, &items) == nil {
				var layer layerData
				for _, it := range items {
					if b, ok := readCardBox(it); ok {
						layer.items = append(layer.items, b)
					}
				}
				if len(layer.items) > 0 {
					layers = append(layers, layer)
				}
			}
			continue
		}
		if b, ok := readCardBox(raw); ok {
			layers = append(layers, layerData{box: b})
		}
	}
	if len(layers) == 0 {
		return false
	}
	m.cardFrame("diagram", jsonString(obj["title"]), func() {
		app := m.app
		ui.Column().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			for i, layer := range layers {
				if i > 0 && arrows {
					ui.Text("↓").Style(
						s.FontSize(bodySize(app)),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
				renderBox := func(box cardBox, grow bool) {
					style := []s.Attr{
						s.Padding(8, 10), s.Radius(8), s.Gap(2),
						s.Background(func() s.Color { return app.Palette.Get().Paper }),
						s.BorderWidth(1), s.BorderColor(func() s.Color { return app.Palette.Get().Line }),
						s.Align(s.Center),
					}
					if grow {
						style = append(style, s.Grow(1), s.MinWidth(80))
					}
					ui.Column().Style(style...).Children(func() {
						if box.title != "" {
							ui.Text(box.title).Style(
								s.FontSize(bodySize(app)), s.FontWeight(s.Medium), s.TextAlign(s.Center),
								s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
							)
						}
						if box.text != "" {
							ui.Text(box.text).Style(
								s.FontSize(metaSize(app)), s.TextAlign(s.Center), s.Wrap(true),
								s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
							)
						}
					})
				}
				if len(layer.items) > 0 {
					ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Wrap(true), s.Justify(s.Center)).Children(func() {
						for _, item := range layer.items {
							renderBox(item, false)
						}
					})
				} else {
					renderBox(layer.box, false)
				}
			}
		})
	})
	return true
}

type cardStep struct {
	title string
	text  string
}

func (m *Model) stepsCard(body string) bool {
	obj, ok := decodeObject(body)
	if !ok {
		return false
	}
	var rawSteps []json.RawMessage
	if json.Unmarshal(obj["steps"], &rawSteps) != nil || len(rawSteps) == 0 {
		return false
	}
	var all []cardStep
	for _, raw := range rawSteps {
		so, ok := decodeObject(string(raw))
		if !ok {
			continue
		}
		st := cardStep{title: jsonString(so["title"]), text: jsonString(so["text"])}
		if st.title != "" || st.text != "" {
			all = append(all, st)
		}
	}
	if len(all) == 0 {
		return false
	}
	more := max(0, len(all)-20)
	if len(all) > 20 {
		all = all[:20]
	}
	at := ui.NewSignal(0)
	showAll := ui.NewSignal(false)
	m.cardFrame("steps", jsonString(obj["title"]), func() {
		app := m.app
		index := func() int {
			i := at.Get()
			if i < 0 {
				return 0
			}
			if i >= len(all) {
				return len(all) - 1
			}
			return i
		}
		stepView := func(st cardStep, n int) {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(8), s.Radius(8),
				s.Background(func() s.Color { return app.Palette.Get().Paper })).Children(func() {
				if st.title != "" {
					title := st.title
					if n > 0 {
						title = fmt.Sprintf("%d. %s", n, st.title)
					}
					ui.Text(title).Style(
						s.FontSize(bodySize(app)), s.FontWeight(s.Medium),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				}
				if st.text != "" {
					ui.Text(st.text).Selectable().Style(
						s.FontSize(metaSize(app)), s.LineHeight(1.5), s.Wrap(true),
						s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
					)
				}
			})
		}
		ui.Show(func() bool { return showAll.Get() }, func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				for i, st := range all {
					stepView(st, i+1)
				}
			})
		}, func() {
			ui.Column().Style(s.Width(s.Fill), s.Gap(6)).Children(func() {
				if len(all) > 1 {
					ui.Row().Style(s.Gap(4), s.Wrap(true)).Children(func() {
						for i := range all {
							n := i
							ui.Button(fmt.Sprintf("%d", n+1)).Key(fmt.Sprintf("chat-card-step:%d", n)).
								Label(fmt.Sprintf("%d", n+1)).
								OnClick(func() { at.Set(n) }).
								Style(
									s.Width(28), s.Height(26), s.Padding(0), s.Radius(6), s.FontSize(12),
									s.Background(func() s.Color {
										if index() == n {
											return app.Palette.Get().Accent
										}
										return app.Palette.Get().Paper
									}),
									s.TextColor(func() s.Color {
										if index() == n {
											return app.Palette.Get().Paper
										}
										return app.Palette.Get().Muted
									}),
								)
						}
					})
				}
				stepView(all[index()], 0)
			})
		})
		if more > 0 {
			ui.Text(fmt.Sprintf(i18n.T("chat.cardMoreSteps"), more)).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Show(func() bool { return !showAll.Get() }, func() {
				ui.Button(func() string { return i18n.T("chat.cardPrev") }).Key("chat-card-prev").
					Disabled(func() bool { return index() == 0 }).
					OnClick(func() { at.Set(max(0, at.Get()-1)) }).
					Style(s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12))
				ui.Button(func() string { return i18n.T("chat.cardNext") }).Key("chat-card-next").
					Disabled(func() bool { return index() >= len(all)-1 }).
					OnClick(func() { at.Set(min(len(all)-1, at.Get()+1)) }).
					Style(s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12))
			}, func() {})
			ui.Box().Style(s.Grow(1))
			ui.Button(func() string {
				if showAll.Get() {
					return i18n.T("chat.cardStepByStep")
				}
				return i18n.T("chat.cardAllSteps")
			}).Key("chat-card-steps-all").OnClick(func() { showAll.Set(!showAll.Get()) }).
				Style(s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12))
		})
	})
	return true
}

func (m *Model) draftCard(body string) bool {
	obj, ok := decodeObject(body)
	if !ok {
		return false
	}
	var rawVariants []json.RawMessage
	if json.Unmarshal(obj["variants"], &rawVariants) != nil || len(rawVariants) == 0 {
		return false
	}
	type variant struct {
		label   string
		subject string
		text    string
	}
	var variants []variant
	for _, raw := range rawVariants {
		vo, ok := decodeObject(string(raw))
		if !ok {
			continue
		}
		v := variant{label: jsonString(vo["label"]), subject: jsonString(vo["subject"]), text: jsonString(vo["text"])}
		if v.text != "" {
			variants = append(variants, v)
		}
	}
	if len(variants) == 0 {
		return false
	}
	more := max(0, len(variants)-3)
	if len(variants) > 3 {
		variants = variants[:3]
	}
	sendVia, sendTo := "", ""
	if raw, ok := obj["send"]; ok {
		so, ok := decodeObject(string(raw))
		if ok {
			via := jsonString(so["via"])
			if via == "lark" || via == "weixin" || via == "github" {
				sendVia = via
				sendTo = jsonString(so["to"])
			}
		}
	}
	at := ui.NewSignal(0)
	copied := ui.NewSignal(false)
	sending := ui.NewSignal(false)
	sent := ui.NewSignal(false)
	failed := ui.NewSignal(false)
	m.cardFrame("draft", jsonString(obj["title"]), func() {
		app := m.app
		index := func() int {
			i := at.Get()
			if i < 0 || i >= len(variants) {
				return 0
			}
			return i
		}
		whole := func() string {
			v := variants[index()]
			if v.subject != "" {
				return v.subject + "\n\n" + v.text
			}
			return v.text
		}
		if len(variants) > 1 {
			ui.Row().Style(s.Gap(4), s.Wrap(true)).Children(func() {
				for i, v := range variants {
					n := i
					label := v.label
					if label == "" {
						label = string(rune('A' + i))
					}
					ui.Button(label).Key(fmt.Sprintf("chat-card-version:%d", n)).
						Label(label).OnClick(func() { at.Set(n); sent.Set(false); failed.Set(false) }).
						Style(
							s.Height(26), s.Padding(0, 10), s.Radius(6), s.FontSize(12),
							s.Background(func() s.Color {
								if index() == n {
									return app.Palette.Get().Accent
								}
								return app.Palette.Get().Paper
							}),
							s.TextColor(func() s.Color {
								if index() == n {
									return app.Palette.Get().Paper
								}
								return app.Palette.Get().Muted
							}),
						)
				}
			})
		}
		v := variants[index()]
		ui.Column().Style(s.Width(s.Fill), s.Gap(4), s.Padding(8), s.Radius(8),
			s.Background(func() s.Color { return app.Palette.Get().Paper })).Children(func() {
			if v.subject != "" {
				ui.Text(v.subject).Style(
					s.FontSize(bodySize(app)), s.FontWeight(s.Medium),
					s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
				)
			}
			ui.Text(v.text).Selectable().Style(
				s.FontSize(metaSize(app)), s.LineHeight(1.5), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		})
		if more > 0 {
			ui.Text(fmt.Sprintf(i18n.T("chat.cardMoreVersions"), more)).Style(
				s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
			)
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(6), s.Align(s.Center)).Children(func() {
			ui.Button(func() string {
				if copied.Get() {
					return i18n.T("chat.cardCopied")
				}
				return i18n.T("chat.cardCopy")
			}).Key("chat-card-copy").OnClick(func() {
				if c := ui.Current(); c != nil {
					c.WriteClipboard(whole())
					copied.Set(true)
				}
			}).Style(s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12))
			if sendVia != "" && sendTo != "" {
				ui.Button(func() string {
					if sent.Get() {
						return i18n.T("chat.cardSendAsked")
					}
					return fmt.Sprintf(i18n.T("chat.cardSend"), sendVia, sendTo)
				}).Key("chat-card-send").Disabled(func() bool { return sending.Get() || sent.Get() }).
					OnClick(func() {
						if sending.Get() || sent.Get() {
							return
						}
						sending.Set(true)
						failed.Set(false)
						m.sendCardText(whole(), func(err error) {
							sending.Set(false)
							if err != nil {
								failed.Set(true)
								return
							}
							sent.Set(true)
						})
					}).Style(s.Height(28), s.Padding(0, 10), s.Radius(6), s.FontSize(12))
			}
			if failed.Get() {
				ui.Text(i18n.T("chat.cardSendFailed")).Style(
					s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Error }),
				)
			}
		})
	})
	return true
}

func (m *Model) sendCardText(text string, done func(error)) {
	s := m.current()
	if s == nil {
		if done != nil {
			done(fmt.Errorf("no session"))
		}
		return
	}
	taskID, tabID := s.id, s.tabID
	if tabID == "" {
		tabID = s.liveTabID
	}
	go func() {
		ctx, cancel := contextWithTimeout()
		defer cancel()
		args := map[string]any{"taskId": taskID, "prompt": text}
		if tabID != "" {
			args["tabId"] = tabID
		}
		var reply struct {
			Delivered bool `json:"delivered"`
			Queued    bool `json:"queued"`
		}
		err := m.do(ctx, "tab.send", args, &reply)
		if err == nil && !reply.Delivered && !reply.Queued {
			err = fmt.Errorf("not delivered")
		}
		m.dispatch(func() {
			if err != nil {
				m.chatToast(i18n.Peek("chat.cardSendFailed"), "error")
			}
			if done != nil {
				done(err)
			}
		})
	}()
}

func contextWithTimeout() (ctx context.Context, cancel context.CancelFunc) {
	return context.WithTimeout(context.Background(), 60*time.Second)
}

var roveTagRe = regexp.MustCompile(`<rove-([a-z]+)([^>]*)>`)
var titleRe = regexp.MustCompile(`(?s)<rove-title[^>]*>(.*?)</rove-title>`)
var attrRe = regexp.MustCompile(`\s([a-z]+)\s*=\s*"([^"]*)"`)

func tagAttrs(raw string) map[string]string {
	out := map[string]string{}
	for _, m := range attrRe.FindAllStringSubmatch(raw, -1) {
		out[m[1]] = m[2]
	}
	return out
}

func (m *Model) widgetCard(body string) bool {
	source := strings.TrimSpace(body)
	if len(source) > 16000 || !roveTagRe.MatchString(source) {
		return false
	}
	title := ""
	if sub := titleRe.FindStringSubmatch(source); len(sub) > 1 {
		title = strings.TrimSpace(sub[1])
	}
	m.cardFrame("widget", title, func() {
		app := m.app
		var lines []string
		for _, hit := range roveTagRe.FindAllStringSubmatch(source, -1) {
			kind := hit[1]
			if kind == "title" {
				continue
			}
			attrs := tagAttrs(hit[2])
			label := attrs["label"]
			if label == "" {
				label = attrs["name"]
			}
			if kind == "send" {
				if label != "" {
					lines = append(lines, "▶ "+label)
				}
				continue
			}
			if label == "" {
				continue
			}
			value := attrs["value"]
			if unit := attrs["unit"]; unit != "" {
				if value != "" {
					value += " " + unit
				} else {
					value = unit
				}
			}
			if value == "" {
				value = "—"
			}
			lines = append(lines, label+": "+value)
		}
		if len(lines) > 0 {
			ui.Column().Style(s.Width(s.Fill), s.Gap(4)).Children(func() {
				for _, line := range lines {
					ui.Text(line).Style(
						s.FontSize(bodySize(app)),
						s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
					)
				}
			})
		}
		ui.Text(i18n.T("chat.cardWidgetNote")).Style(
			s.FontSize(metaSize(app)), s.LineHeight(1.4), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	return true
}

func (m *Model) locationCard(body string) bool {
	obj, ok := decodeObject(body)
	if !ok {
		return false
	}
	title := fmt.Sprintf(i18n.T("chat.cardLocationAsk"), i18n.T("chat.cardLocationBot"))
	m.cardFrame("location", title, func() {
		app := m.app
		if reason := jsonString(obj["reason"]); reason != "" {
			ui.Text(reason).Style(
				s.FontSize(bodySize(app)), s.LineHeight(1.4), s.Wrap(true),
				s.TextColor(func() s.Color { return app.Palette.Get().Ink }),
			)
		}
		ui.Text(i18n.T("chat.cardLocationNote")).Style(
			s.FontSize(metaSize(app)), s.LineHeight(1.4), s.Wrap(true),
			s.TextColor(func() s.Color { return app.Palette.Get().Muted }),
		)
		ui.Text(i18n.T("chat.cardLocationDenied")).Style(
			s.FontSize(metaSize(app)), s.TextColor(func() s.Color { return app.Palette.Get().Subtle }),
		)
	})
	return true
}
