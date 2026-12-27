package artifacts

import (
	"encoding/base64"
	"encoding/json"
	"net/url"
	"regexp"
	"sort"
	"strings"
)

type nbOutput struct {
	kind     string
	text     string
	isError  bool
	src      string
	width    int
	height   int
	hasSize  bool
	backdrop string
	html     string
	setups   int
	mime     string
}

type nbCell struct {
	kind        string
	source      string
	language    string
	count       int
	hasCount    bool
	outputs     []nbOutput
	attachments map[string]string
}

type notebook struct {
	cells   []nbCell
	setups  []string
	fault   *jsonFault
	problem string
}

func textIn(value any) string {
	switch v := value.(type) {
	case string:
		return v
	case []any:
		var b strings.Builder
		for _, part := range v {
			if s, ok := part.(string); ok {
				b.WriteString(s)
			}
		}
		return b.String()
	}
	return ""
}

func objOf(value any) map[string]any {
	if m, ok := value.(map[string]any); ok {
		return m
	}
	return map[string]any{}
}

func listOf(value any) []any {
	if l, ok := value.([]any); ok {
		return l
	}
	return nil
}

var (
	nbImageRe     = regexp.MustCompile(`(?i)^image/(?:png|jpe?g|gif|webp|bmp)$`)
	nbLoadsAwayRe = regexp.MustCompile(`(?i)<script\b[^>]*\bsrc\s*=\s*["']?(?:https?:)?//`)
	nbScriptRe    = regexp.MustCompile(`(?i)<script\b`)
	nbStripRe     = regexp.MustCompile(`(?is)<(?:script|style)\b.*?</(?:script|style)\s*>|<!--.*?-->`)
	nbOldKeys     = map[string]string{
		"text": "text/plain", "html": "text/html", "png": "image/png", "jpeg": "image/jpeg",
		"svg": "image/svg+xml", "latex": "text/latex", "json": "application/json", "javascript": "application/javascript",
	}
)

func setupOnly(html string) bool {
	if !nbScriptRe.MatchString(html) {
		return false
	}
	return strings.TrimSpace(nbStripRe.ReplaceAllString(html, "")) == ""
}

func prettyJSON(value any) string {
	if s, ok := value.(string); ok {
		return s
	}
	b, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return ""
	}
	return string(b)
}

func pngSize(b64 string) (int, int, bool) {
	if !strings.HasPrefix(b64, "iVBORw0KGgo") {
		return 0, 0, false
	}
	head := b64
	if len(head) > 32 {
		head = head[:32]
	}
	raw, err := base64.StdEncoding.DecodeString(head)
	if err != nil || len(raw) < 24 {
		return 0, 0, false
	}
	at := func(from int) int {
		return int(raw[from])<<24 | int(raw[from+1])<<16 | int(raw[from+2])<<8 | int(raw[from+3])
	}
	return at(16), at(20), true
}

func imageOutput(mime string, value any, metadata map[string]any) nbOutput {
	svg := mime == "image/svg+xml"
	body := textIn(value)
	var src string
	if svg {
		body = nbSanitizeUTF16(body)
		src = "data:" + mime + "," + url.PathEscape(body)
	} else {
		body = strings.Join(strings.Fields(body), "")
		src = "data:" + mime + ";base64," + body
	}
	out := nbOutput{kind: "image", src: src}
	meta := objOf(metadata[mime])
	w, okW := meta["width"].(float64)
	h, okH := meta["height"].(float64)
	if okW && okH && w > 0 && h > 0 {
		out.width, out.height, out.hasSize = int(w), int(h), true
	} else if mime == "image/png" {
		if pw, ph, ok := pngSize(body); ok {
			out.width, out.height, out.hasSize = pw, ph, true
		}
	}
	if b, ok := metadata["needs_background"].(string); ok && (b == "light" || b == "dark") {
		out.backdrop = b
	}
	return out
}

type nbBest struct {
	kind   string
	output nbOutput
	html   string
}

func bestOf(data map[string]any, metadata map[string]any) *nbBest {
	keys := make([]string, 0, len(data))
	for k := range data {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	imageMime := ""
	for _, k := range keys {
		if nbImageRe.MatchString(k) {
			imageMime = k
			break
		}
	}
	var image *nbOutput
	if imageMime != "" {
		out := imageOutput(imageMime, data[imageMime], metadata)
		image = &out
	}
	html := textIn(data["text/html"])
	if html != "" && !(image != nil && nbLoadsAwayRe.MatchString(html)) {
		if setupOnly(html) {
			return &nbBest{kind: "setup", html: html}
		}
		return &nbBest{kind: "html", output: nbOutput{kind: "html", html: html}}
	}
	if textIn(data["image/svg+xml"]) != "" {
		out := imageOutput("image/svg+xml", data["image/svg+xml"], metadata)
		return &nbBest{kind: "output", output: out}
	}
	if image != nil {
		return &nbBest{kind: "output", output: *image}
	}
	if markdown := textIn(data["text/markdown"]); markdown != "" {
		return &nbBest{kind: "output", output: nbOutput{kind: "markdown", text: markdown}}
	}
	latex := strings.TrimSpace(textIn(data["text/latex"]))
	if latex != "" {
		if len(latex) >= 4 && strings.HasPrefix(latex, `\[`) && strings.HasSuffix(latex, `\]`) {
			latex = "$$" + latex[2:len(latex)-2] + "$$"
		}
		if !strings.HasPrefix(latex, "$") && !strings.HasPrefix(latex, `\begin{`) {
			latex = "$$\n" + latex + "\n$$"
		}
		return &nbBest{kind: "output", output: nbOutput{kind: "markdown", text: latex}}
	}
	if script := textIn(data["application/javascript"]); script != "" {
		script = regexp.MustCompile(`(?i)</(?=script)`).ReplaceAllString(script, "<\\/")
		return &nbBest{kind: "setup", html: "<script>" + script + "</script>"}
	}
	if v, ok := data["application/json"]; ok {
		return &nbBest{kind: "output", output: nbOutput{kind: "text", text: prettyJSON(v)}}
	}
	mime := ""
	if _, ok := data["text/plain"]; ok {
		mime = "text/plain"
	} else {
		for _, k := range keys {
			if strings.HasPrefix(k, "text/") {
				mime = k
				break
			}
		}
	}
	if mime != "" {
		return &nbBest{kind: "output", output: nbOutput{kind: "text", text: textIn(data[mime])}}
	}
	if len(keys) > 0 {
		return &nbBest{kind: "output", output: nbOutput{kind: "unknown", mime: keys[0]}}
	}
	return nil
}

func oldOutputData(output map[string]any) map[string]any {
	out := map[string]any{}
	for key, mime := range nbOldKeys {
		if v, ok := output[key]; ok {
			out[mime] = v
		}
	}
	return out
}

func lastState(line string) string {
	end := strings.TrimRight(line, "\r")
	if i := strings.LastIndexByte(end, '\r'); i >= 0 {
		return end[i+1:]
	}
	return end
}

func overwritten(text string) string {
	if !strings.ContainsRune(text, '\r') {
		return text
	}
	lines := strings.Split(text, "\n")
	for i, line := range lines {
		lines[i] = lastState(line)
	}
	return strings.Join(lines, "\n")
}

func outputsOf(raw any, setups *[]string) []nbOutput {
	var out []nbOutput
	for _, value := range listOf(raw) {
		output := objOf(value)
		outType, _ := output["output_type"].(string)
		if outType == "stream" {
			name, _ := output["name"].(string)
			if name == "" {
				name, _ = output["stream"].(string)
			}
			isErr := name == "stderr"
			text := textIn(output["text"])
			if n := len(out); n > 0 && out[n-1].kind == "text" && out[n-1].isError == isErr {
				out[n-1].text += text
			} else {
				out = append(out, nbOutput{kind: "text", text: text, isError: isErr})
			}
		} else if outType == "error" || outType == "pyerr" {
			var trace string
			for _, line := range listOf(output["traceback"]) {
				if s, ok := line.(string); ok {
					if trace != "" {
						trace += "\n"
					}
					trace += s
				}
			}
			if trace == "" {
				ename := textIn(output["ename"])
				evalue := textIn(output["evalue"])
				trace = ename + ": " + evalue
			}
			out = append(out, nbOutput{kind: "text", text: trace, isError: true})
		} else {
			data := map[string]any{}
			if d, ok := output["data"].(map[string]any); ok {
				data = d
			} else {
				data = oldOutputData(output)
			}
			best := bestOf(data, objOf(output["metadata"]))
			if best == nil {
				continue
			}
			switch best.kind {
			case "setup":
				*setups = append(*setups, best.html)
			case "html":
				html := best.output.html
				if nbScriptRe.MatchString(html) {
					best.output.setups = len(*setups)
				}
				out = append(out, best.output)
			default:
				out = append(out, best.output)
			}
		}
	}
	for i := range out {
		if out[i].kind == "text" {
			out[i].text = overwritten(out[i].text)
		}
	}
	return out
}

func cellOf(raw any, language string, setups *[]string) *nbCell {
	cell := objOf(raw)
	ct, _ := cell["cell_type"].(string)
	heading := ct == "heading"
	kind := ct
	if heading {
		kind = "markdown"
	}
	if kind != "code" && kind != "markdown" && kind != "raw" {
		return nil
	}
	attachments := map[string]string{}
	for name, bundle := range objOf(cell["attachments"]) {
		best := bestOf(objOf(bundle), map[string]any{})
		if best != nil && best.kind == "output" && best.output.kind == "image" {
			attachments[name] = best.output.src
		}
	}
	own := language
	if vs := objOf(objOf(cell["metadata"])["vscode"]); vs != nil {
		if id, ok := vs["languageId"].(string); ok && id != "" {
			own = id
		}
	}
	if own == "" || own == language {
		if lang, ok := cell["language"].(string); ok && lang != "" {
			own = lang
		}
	}
	var source string
	if c, ok := cell["source"]; ok {
		source = textIn(c)
	} else {
		source = textIn(cell["input"])
	}
	source = strings.ReplaceAll(source, "\r\n", "\n")
	if heading {
		level := 1
		if f, ok := cell["level"].(float64); ok {
			level = int(f)
		}
		if level < 1 {
			level = 1
		}
		if level > 6 {
			level = 6
		}
		source = strings.Repeat("#", level) + " " + source
	}
	var count int
	hasCount := false
	if v, ok := cell["execution_count"].(float64); ok {
		count, hasCount = int(v), true
	} else if v, ok := cell["prompt_number"].(float64); ok {
		count, hasCount = int(v), true
	}
	out := &nbCell{
		kind: kind, source: source, language: strings.ToLower(own),
		count: count, hasCount: hasCount, attachments: attachments,
	}
	if kind == "code" {
		out.outputs = outputsOf(cell["outputs"], setups)
	}
	return out
}

func rawCells(text string) (cells []any, meta any, at int) {
	tree := parseJSON(text)
	at = 0
	if tree.fault != nil {
		at = tree.fault.at
	}
	if len(tree.kinds) == 0 || jsonKindOf(tree, 0) != jsonObject {
		return nil, nil, at
	}
	read := func(node int) any {
		if tree.ends[node] > at {
			return nil
		}
		start, end := tree.starts[node], tree.ends[node]
		if end > len(text) {
			end = len(text)
		}
		var v any
		if json.Unmarshal([]byte(text[start:end]), &v) != nil {
			return nil
		}
		return v
	}
	for node := 1; node < tree.nexts[0]; node = tree.nexts[node] {
		key := ""
		if jsonIsKeyed(tree, node) {
			key = jsonKeyText(tree, node)
		}
		if key == "metadata" {
			meta = read(node)
		}
		if key != "cells" || jsonKindOf(tree, node) != jsonArray {
			continue
		}
		for cell := node + 1; cell < tree.nexts[node]; cell = tree.nexts[cell] {
			cells = append(cells, read(cell))
		}
	}
	return cells, meta, at
}

func parseNotebook(source string) *notebook {
	text := strings.TrimPrefix(source, "\ufeff")
	var root map[string]any
	var fault *jsonFault
	problem := ""
	if err := json.Unmarshal([]byte(text), &root); err != nil {
		cells, meta, at := rawCells(text)
		fault = &jsonFault{at: at}
		if len(cells) == 0 {
			return &notebook{fault: fault, problem: "json"}
		}
		root = map[string]any{"cells": cells, "metadata": meta}
	}
	var raws []any
	if sheets, ok := root["worksheets"].([]any); ok {
		for _, sheet := range sheets {
			raws = append(raws, listOf(objOf(sheet)["cells"])...)
		}
	} else if cells, ok := root["cells"].([]any); ok {
		raws = cells
	}
	if raws == nil {
		return &notebook{problem: "shape"}
	}
	meta := objOf(root["metadata"])
	named := textIn(objOf(meta["language_info"])["name"])
	if named == "" {
		named = textIn(objOf(meta["kernelspec"])["language"])
	}
	language := "python"
	if named != "" {
		language = named
	}
	book := &notebook{fault: fault, problem: problem}
	for _, raw := range raws {
		if cell := cellOf(raw, language, &book.setups); cell != nil {
			book.cells = append(book.cells, *cell)
		}
	}
	return book
}

func nbSanitizeUTF16(s string) string {
	var b strings.Builder
	for _, r := range s {
		if r >= 0xd800 && r <= 0xdfff {
			b.WriteRune('\uFFFD')
		} else {
			b.WriteRune(r)
		}
	}
	return b.String()
}
