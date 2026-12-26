package pagebundle

import (
	"bytes"
	"encoding/base64"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/net/html"
)

const (
	maxPageFiles = 60
	maxPageBytes = 20 * 1024 * 1024
	maxCSSDepth  = 4
	HTMLPolicy   = "default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline' data:"
	LivePolicy   = "default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: data:; worker-src blob:; style-src 'unsafe-inline' data:; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'none'; base-uri 'none'; form-action 'none'"
	noDNSHints   = `<meta http-equiv="x-dns-prefetch-control" content="off">`
)

var pageTypes = map[string]string{
	"css":   "text/css",
	"js":    "text/javascript",
	"mjs":   "text/javascript",
	"png":   "image/png",
	"jpg":   "image/jpeg",
	"jpeg":  "image/jpeg",
	"gif":   "image/gif",
	"webp":  "image/webp",
	"svg":   "image/svg+xml",
	"woff":  "font/woff",
	"woff2": "font/woff2",
	"ttf":   "font/ttf",
	"otf":   "font/otf",
}

var (
	cssRefRe    = regexp.MustCompile(`(?is)/\*.*?(?:\*/|$)|(url\(\s{0,9}|@import\s{1,9})(?:"([^"\n]*)"|'([^'\n]*)'|([^\s"'()]+))`)
	moduleRefRe = regexp.MustCompile(`\b(?:from|import)\s{0,9}(?:\(\s{0,9})?["']([^"'\s]{1,200})["']`)
	schemeRe    = regexp.MustCompile(`^[a-z][a-z0-9+.-]*:`)
	styleClose  = regexp.MustCompile(`(?i)</style`)
	foreignTag  = regexp.MustCompile(`(?i)<(/?)(link|iframe|frame|frameset|object|embed|portal|fencedframe)([^a-z0-9-]|$)`)
	svgLiveRe   = regexp.MustCompile(`(?i)<script\b|<title\b|<foreignObject\b|:hover\b|\son[a-z]+\s*=`)
	doctypeRe   = regexp.MustCompile(`(?i)^\s*<!doctype[^>]*>`)
	headOpenRe  = regexp.MustCompile(`(?i)<head\b[^>]*>`)
)

type Bundle struct {
	HTML      string
	NotLoaded []string
	Bytes     int64
	Reads     int
}

type pageFile struct {
	rel  string
	typ  string
	body []byte
}

type ReadFunc func(rel string) (body []byte, outside bool, size int64, ok bool)

type pageBuilder struct {
	path      string
	read      ReadFunc
	files     map[string]*pageFile
	missing   map[string]bool
	bytes     int64
	notLoaded []string
}

func typeOf(rel string) string {
	dot := strings.LastIndexByte(rel, '.')
	if dot < 0 {
		return ""
	}
	return pageTypes[strings.ToLower(rel[dot+1:])]
}

func resolveRef(fromPath, src string) (string, bool) {
	ref := strings.TrimSpace(src)
	if ref == "" || schemeRe.MatchString(ref) || strings.HasPrefix(ref, "/") || strings.HasPrefix(ref, "\\") {
		return "", false
	}
	if i := strings.IndexAny(ref, "?#"); i >= 0 {
		ref = ref[:i]
	}
	decoded, err := urlUnescape(ref)
	if err != nil {
		return "", false
	}
	parts := []string{}
	if i := strings.LastIndexByte(fromPath, '/'); i >= 0 {
		parts = strings.Split(fromPath[:i], "/")
	}
	for _, seg := range strings.Split(decoded, "/") {
		switch seg {
		case "", ".":
			continue
		case "..":
			if len(parts) == 0 {
				return "", false
			}
			parts = parts[:len(parts)-1]
		default:
			parts = append(parts, seg)
		}
	}
	return strings.Join(parts, "/"), true
}

func urlUnescape(s string) (string, error) {
	if !strings.ContainsRune(s, '%') {
		return s, nil
	}
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		if s[i] == '%' && i+2 < len(s) {
			hi, ok1 := hexVal(s[i+1])
			lo, ok2 := hexVal(s[i+2])
			if ok1 && ok2 {
				b.WriteByte(hi<<4 | lo)
				i += 2
				continue
			}
		}
		b.WriteByte(s[i])
	}
	return b.String(), nil
}

func hexVal(c byte) (byte, bool) {
	switch {
	case c >= '0' && c <= '9':
		return c - '0', true
	case c >= 'a' && c <= 'f':
		return c - 'a' + 10, true
	case c >= 'A' && c <= 'F':
		return c - 'A' + 10, true
	}
	return 0, false
}

func dataURL(typ string, body []byte) string {
	return "data:" + typ + ";base64," + base64.StdEncoding.EncodeToString(body)
}

func (b *pageBuilder) markNotLoaded(ref string) {
	ref = strings.TrimSpace(ref)
	if ref == "" {
		return
	}
	if !b.missing[ref] {
		b.missing[ref] = true
		b.notLoaded = append(b.notLoaded, ref)
	}
}

func (b *pageBuilder) file(rel string) *pageFile {
	if f, ok := b.files[rel]; ok {
		return f
	}
	if len(b.files) >= maxPageFiles {
		return nil
	}
	typ := typeOf(rel)
	if typ == "" {
		b.files[rel] = nil
		return nil
	}
	body, outside, size, ok := b.read(rel)
	if !ok || (outside && !strings.HasPrefix(b.path, "/")) || b.bytes+size > maxPageBytes {
		b.files[rel] = nil
		return nil
	}
	b.bytes += size
	f := &pageFile{rel: rel, typ: typ, body: body}
	b.files[rel] = f
	return f
}

func (b *pageBuilder) find(ref, from string, depth int) *pageFile {
	trimmed := strings.TrimSpace(ref)
	low := strings.ToLower(trimmed)
	if trimmed == "" || strings.HasPrefix(low, "data:") || strings.HasPrefix(low, "blob:") || strings.HasPrefix(trimmed, "#") {
		return nil
	}
	rel, ok := resolveRef(from, ref)
	if !ok {
		b.markNotLoaded(trimmed)
		return nil
	}
	if typ := typeOf(rel); typ != "" && depth <= maxCSSDepth {
		if f := b.file(rel); f != nil {
			if f.typ == "text/css" {
				f = &pageFile{rel: f.rel, typ: f.typ, body: []byte(b.css(string(f.body), f.rel, depth))}
			}
			return f
		}
	}
	b.markNotLoaded(trimmed)
	return nil
}

func (b *pageBuilder) loadURL(ref, from string, depth int) string {
	f := b.find(ref, from, depth)
	if f == nil {
		return ""
	}
	return dataURL(f.typ, f.body)
}

func (b *pageBuilder) css(text, from string, depth int) string {
	matches := cssRefRe.FindAllStringSubmatchIndex(text, -1)
	if len(matches) == 0 {
		return text
	}
	var out strings.Builder
	last := 0
	for _, m := range matches {
		out.WriteString(text[last:m[0]])
		last = m[1]
		var ref string
		if m[4] >= 0 {
			ref = text[m[4]:m[5]]
		} else if m[6] >= 0 {
			ref = text[m[6]:m[7]]
		} else if m[8] >= 0 {
			ref = text[m[8]:m[9]]
		}
		if m[2] < 0 {
			out.WriteString(text[m[0]:m[1]])
			continue
		}
		token := text[m[2]:m[3]]
		if url := b.loadURL(ref, from, depth+1); url != "" {
			out.WriteString(token)
			out.WriteByte('"')
			out.WriteString(url)
			out.WriteByte('"')
		} else {
			out.WriteString(text[m[0]:m[1]])
		}
	}
	out.WriteString(text[last:])
	return out.String()
}

func (b *pageBuilder) noteModules(code string) {
	for _, m := range moduleRefRe.FindAllStringSubmatch(code, -1) {
		if len(m) < 2 {
			continue
		}
		ref := m[1]
		if strings.HasPrefix(ref, "data:") || strings.HasPrefix(ref, "blob:") {
			continue
		}
		b.markNotLoaded(ref)
	}
}

func attrIndex(n *html.Node, key string) int {
	for i := range n.Attr {
		if n.Attr[i].Key == key {
			return i
		}
	}
	return -1
}

func setAttr(n *html.Node, key, val string) {
	if i := attrIndex(n, key); i >= 0 {
		n.Attr[i].Val = val
		return
	}
	n.Attr = append(n.Attr, html.Attribute{Key: key, Val: val})
}

func removeAttr(n *html.Node, key string) {
	for i := range n.Attr {
		if n.Attr[i].Key == key {
			n.Attr = append(n.Attr[:i], n.Attr[i+1:]...)
			return
		}
	}
}

func nodeText(n *html.Node) string {
	var b strings.Builder
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if c.Type == html.TextNode {
			b.WriteString(c.Data)
		} else {
			b.WriteString(nodeText(c))
		}
	}
	return b.String()
}

func setNodeText(n *html.Node, text string) {
	for n.FirstChild != nil {
		n.RemoveChild(n.FirstChild)
	}
	n.AppendChild(&html.Node{Type: html.TextNode, Data: text})
}

func (b *pageBuilder) walk(n *html.Node) {
	if n.Type == html.ElementNode {
		switch n.Data {
		case "style":
			setNodeText(n, b.css(nodeText(n), b.path, 0))
		case "link":
			tokens := strings.Fields(strings.ToLower(attrOr(n, "rel")))
			wanted := false
			for _, t := range tokens {
				if t == "stylesheet" {
					wanted = true
				}
				if t == "alternate" {
					wanted = false
				}
			}
			var f *pageFile
			if wanted {
				if i := attrIndex(n, "href"); i >= 0 {
					f = b.find(n.Attr[i].Val, b.path, 0)
				}
			}
			if f == nil || f.typ != "text/css" {
				removeNode(n)
				return
			}
			style := &html.Node{Type: html.ElementNode, Data: "style"}
			if i := attrIndex(n, "media"); i >= 0 {
				style.Attr = append(style.Attr, html.Attribute{Key: "media", Val: n.Attr[i].Val})
			}
			text := b.css(string(f.body), f.rel, 0)
			text = styleClose.ReplaceAllStringFunc(text, func(m string) string {
				return "<\\/" + m[2:]
			})
			style.AppendChild(&html.Node{Type: html.TextNode, Data: text})
			n.Parent.InsertBefore(style, n)
			removeNode(n)
			return
		case "img":
			if i := attrIndex(n, "src"); i >= 0 {
				if url := b.loadURL(n.Attr[i].Val, b.path, 0); url != "" {
					n.Attr[i].Val = url
					removeAttr(n, "srcset")
				}
			}
		case "image":
			key := "href"
			if attrIndex(n, key) < 0 {
				key = "xlink:href"
			}
			if i := attrIndex(n, key); i >= 0 {
				if url := b.loadURL(n.Attr[i].Val, b.path, 0); url != "" {
					n.Attr[i].Val = url
				}
			}
		case "iframe", "frame":
			if i := attrIndex(n, "src"); i >= 0 {
				b.find(n.Attr[i].Val, b.path, 0)
			}
		case "script":
			name := ""
			for _, candidate := range []string{"src", "href", "xlink:href"} {
				if attrIndex(n, candidate) >= 0 {
					name = candidate
					break
				}
			}
			var f *pageFile
			if name != "" {
				if i := attrIndex(n, name); i >= 0 {
					if found := b.find(n.Attr[i].Val, b.path, 0); found != nil {
						f = found
						n.Attr[i].Val = dataURL(found.typ, found.body)
					}
				}
			}
			if typ := strings.ToLower(attrOr(n, "type")); typ == "module" {
				code := nodeText(n)
				if f != nil {
					code = string(f.body)
				}
				b.noteModules(code)
			}
		}
	}
	for c := n.FirstChild; c != nil; {
		next := c.NextSibling
		b.walk(c)
		c = next
	}
}

func attrOr(n *html.Node, key string) string {
	if i := attrIndex(n, key); i >= 0 {
		return n.Attr[i].Val
	}
	return ""
}

func removeNode(n *html.Node) {
	if n.Parent != nil {
		n.Parent.RemoveChild(n)
	}
}

func BundlePage(source, path string, read ReadFunc) *Bundle {
	b := &pageBuilder{
		path:    path,
		read:    read,
		files:   map[string]*pageFile{},
		missing: map[string]bool{},
		bytes:   int64(len(source)),
	}
	doc, err := html.Parse(strings.NewReader(source))
	if err != nil {
		return &Bundle{HTML: source, Bytes: int64(len(source)), Reads: 1}
	}
	b.walk(doc)
	var out bytes.Buffer
	out.WriteString("<!doctype html>")
	if root := findElement(doc, "html"); root != nil {
		_ = html.Render(&out, root)
	} else {
		_ = html.Render(&out, doc)
	}
	notLoaded := make([]string, 0, len(b.notLoaded))
	for _, ref := range b.notLoaded {
		if regexp.MustCompile(`(?i)\.eot([?#]|$)`).MatchString(ref) {
			continue
		}
		notLoaded = append(notLoaded, ref)
	}
	return &Bundle{HTML: out.String(), NotLoaded: notLoaded, Bytes: b.bytes, Reads: len(b.files) + 1}
}

func findElement(n *html.Node, name string) *html.Node {
	if n.Type == html.ElementNode && n.Data == name {
		return n
	}
	for c := n.FirstChild; c != nil; c = c.NextSibling {
		if found := findElement(c, name); found != nil {
			return found
		}
	}
	return nil
}

func sanitizeForeign(source string) string {
	return foreignTag.ReplaceAllString(source, "<${1}rove-off-${2}${3}")
}

func HTMLDocument(source string, mode string, policy string) string {
	meta := ""
	if policy != "" {
		meta = `<meta http-equiv="Content-Security-Policy" content="` + policy + `">`
	}
	theme := ""
	if mode == "light" || mode == "dark" {
		theme = `<style>:where(html,body){color-scheme:` + mode + `;background:canvas;color:canvastext}</style>`
	}
	head := meta + noDNSHints + theme
	body := source
	if policy != "" {
		body = sanitizeForeign(source)
	}
	if loc := headOpenRe.FindStringIndex(body); loc != nil {
		return body[:loc[1]] + head + body[loc[1]:]
	}
	if m := doctypeRe.FindString(body); m != "" {
		return m + head + body[len(m):]
	}
	return head + body
}

func SvgIsLive(source string) bool { return svgLiveRe.MatchString(source) }

func SvgPage(source string) string {
	svg := regexp.MustCompile(`(?is)<\?xml.*?\?>`).ReplaceAllString(source, "")
	svg = regexp.MustCompile(`(?is)<!doctype[^>\[]*(?:\[.*?\])?[^>]*>`).ReplaceAllString(svg, "")
	return `<!doctype html><style>body{margin:12px}body>svg[viewBox]{max-width:100%;height:auto}</style>` + svg
}

func validUTF8(s string) string {
	if utf8.ValidString(s) {
		return s
	}
	return strings.ToValidUTF8(s, "\uFFFD")
}
