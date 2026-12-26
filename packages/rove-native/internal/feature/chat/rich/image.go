package rich

import (
	"net/url"
	"path/filepath"
	"regexp"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown/parser"

	"rove-native/internal/feature"
	"rove-native/internal/i18n"
	"rove-native/internal/icons"
)

var (
	mediaRef  = regexp.MustCompile(`(?m)^(images|pdf|files)\[(\d+)\]: (\/.+)\n?`)
	imageFile = regexp.MustCompile(`(?i)\.(png|jpe?g|gif|webp|svg)$`)
)

// SplitRefs takes the `images[0]: /path` lines out of a sent message.
func SplitRefs(text string) (string, []feature.Attachment) {
	var files []feature.Attachment
	clean := mediaRef.ReplaceAllStringFunc(text, func(match string) string {
		sub := mediaRef.FindStringSubmatch(match)
		kind := map[string]string{"images": "image", "pdf": "pdf", "files": "file"}[sub[1]]
		path := strings.TrimSpace(sub[3])
		files = append(files, feature.Attachment{ID: kind + ":" + path, Name: filepath.Base(path), Path: path, Kind: kind})
		return ""
	})
	if files == nil {
		return text, nil
	}
	return strings.TrimSpace(clean), files
}

// imagePath is the file or address a destination shows as a picture, "" when
// it is not one.
func imagePath(dest string, isImage bool) string {
	if remote(dest) {
		// A link to a web page stays a link even if it ends in .png.
		if isImage {
			return dest
		}
		return ""
	}
	path := dest
	for _, p := range []string{"rove://file/", "rove://path/", "file://"} {
		if rest, ok := strings.CutPrefix(path, p); ok {
			path = rest
			if p != "file://" && !strings.HasPrefix(path, "/") {
				path = "/" + path
			}
		}
	}
	if unescaped, err := url.PathUnescape(path); err == nil {
		path = unescaped
	}
	if strings.Contains(path, "://") || !imageFile.MatchString(path) {
		return ""
	}
	return path
}

type picture struct{ path, alt string }

// pictures reports the images of a paragraph that holds nothing else.
func pictures(d *parser.Document, i int) []picture {
	if d.Block(i).Kind != parser.Paragraph {
		return nil
	}
	inl := d.Inlines(i)
	var out []picture
	for at := 0; at < len(inl); {
		in := inl[at]
		switch in.Kind {
		case parser.Image, parser.Link:
			path := imagePath(in.Dest, in.Kind == parser.Image)
			if path == "" {
				return nil
			}
			alt := ""
			for _, child := range inl[at+1 : max(at+1, min(in.Next, len(inl)))] {
				alt += child.Text
			}
			out = append(out, picture{path, alt})
			at = max(at+1, in.Next)
			continue
		case parser.SoftBreak, parser.LineBreak:
		case parser.Text:
			if strings.TrimSpace(in.Text) != "" {
				return nil
			}
		default:
			return nil
		}
		at++
	}
	return out
}

// TextImages lists the pictures a reply shows, for the viewer's order.
func TextImages(text string) []feature.Attachment {
	if !strings.Contains(text, "](") {
		return nil
	}
	d := parser.Parse(text)
	var out []feature.Attachment
	for i := range d.Len() {
		for _, p := range pictures(d, i) {
			out = append(out, feature.Attachment{ID: "image:" + p.path, Name: filepath.Base(p.path), Path: p.path, Kind: "image"})
		}
	}
	return out
}

// imageBlock draws a paragraph of pictures; the parser's own view shows only
// their alt text.
func (v *View) imageBlock(taskID string, d *parser.Document, i int) bool {
	list := pictures(d, i)
	if list == nil {
		return false
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true), s.Align(s.End)).Children(func() {
		for _, p := range list {
			if remote(p.path) {
				v.external(taskID, p)
				continue
			}
			v.thumb(taskID, p.path, p.alt, inlineShape)
		}
	})
	return true
}

func (v *View) external(taskID string, p picture) {
	on := ui.NewSignal(v.allowed[p.path])
	ui.Dynamic(func() {
		if on.Get() {
			v.thumb(taskID, p.path, p.alt, inlineShape)
			return
		}
		host := p.path
		if u, err := url.Parse(p.path); err == nil && u.Host != "" {
			host = u.Host
		}
		sz := v.size()
		ui.Column().Key("chat-image-load:"+p.path).Role(ui.RoleButton).Focusable().Tooltip(p.path).OnClick(func() {
			v.allowed[p.path] = true
			on.Set(true)
		}).Style(
			s.Width(224), s.MaxWidth(s.Fill), s.Height(160), s.Gap(8), s.Padding(0, 12), s.Radius(8),
			s.Align(s.Center), s.Justify(s.Center), s.Cursor(s.CursorPointer), s.Background(v.color(inset)),
		).Children(func() {
			icons.Icon("world").Style(s.Width(20), s.Height(20), s.TextColor(v.color(muted)))
			ui.Text(func() string { return fill("rich.imageFrom", "host", host) }).Style(s.MaxWidth(s.Fill), s.SingleLine(true), s.FontSize(sz.Meta), s.TextColor(v.color(muted)))
			ui.Text(label("rich.imageLoad")).Style(s.FontSize(sz.Meta), s.TextColor(v.color(accent)))
		})
	})
}

type shape uint8

const (
	// thumbShape is an attachment above its message: 80 high, cropped.
	thumbShape shape = iota
	// inlineShape is a picture in a reply: 160 high, whole.
	inlineShape
)

func (v *View) thumb(taskID, path, alt string, sh shape) {
	sig := v.picture(taskID, path, thumbSide)
	name := alt
	if name == "" {
		name = filepath.Base(path)
	}
	height := float32(80)
	if sh == inlineShape {
		height = 160
	}
	ui.Dynamic(func() {
		m := sig.Get()
		switch {
		case m.failed:
			sz := v.size()
			ui.Column().Style(
				s.MinWidth(112), s.MaxWidth(192), s.Height(80), s.Gap(4), s.Padding(0, 8), s.Radius(8),
				s.Align(s.Center), s.Justify(s.Center), s.Background(v.color(inset)),
			).Label(name).Children(func() {
				ui.Text(label("rich.imageFailed")).Style(s.FontSize(sz.Meta), s.TextColor(v.color(errorColor)))
				v.link("chat-image-retry:"+path, label("rich.retry"), func() { v.retry(mediaKey{taskID, path, thumbSide}) })
			})
		case m.src == nil:
			w := float32(96)
			if sh == inlineShape {
				w = 224
			}
			ui.Box().Label(label("rich.loading")).Style(s.Width(w), s.Height(height), s.Radius(8), s.Background(v.color(inset)))
		default:
			hovered := ui.NewSignal(false)
			width := m.w * height / m.h
			fit := ui.Contain
			if sh == thumbShape {
				width, fit = max(80, min(192, width)), ui.Cover
			}
			ui.Box().Key("chat-image:"+path).Role(ui.RoleButton).Focusable().Label(name).Tooltip(name).
				OnHover(hovered.Set).OnClick(func() { v.openGallery(taskID, path) }).Style(
				s.Width(width), s.MaxWidth(s.Fill), s.Height(height), s.Radius(8), s.Overflow(s.Clip),
				s.Cursor(s.CursorPointer), s.Background(v.color(inset)), s.BorderWidth(1),
				s.BorderColor(func() s.Color {
					if hovered.Get() {
						return v.pal().LineActive
					}
					return v.pal().Line
				}),
			).Children(func() {
				ui.Image(m.src).Fit(fit).Style(s.Width(s.Fill), s.Height(s.Fill))
			})
		}
	})
}

// link is a button that reads as a link.
func (v *View) link(key string, text func() string, onClick func()) {
	ui.Button(text).Key(key).OnClick(onClick).Style(
		s.Padding(0), s.BorderWidth(0), s.Background(s.Transparent), s.Cursor(s.CursorPointer),
		s.FontSize(v.size().Meta), s.TextColor(v.color(accent)),
	)
}

// Attachments draws the files sent with a message.
func (v *View) Attachments(taskID string, files []feature.Attachment, right bool) {
	if len(files) == 0 {
		return
	}
	ui.Row().Style(s.Width(s.Fill), s.Gap(4), s.Wrap(true), s.Align(s.End)).Children(func() {
		if right {
			ui.Spacer()
		}
		for _, a := range files {
			if a.Kind == "image" {
				v.thumb(taskID, a.Path, a.Name, thumbShape)
				continue
			}
			v.fileChip(a)
		}
	})
}

func (v *View) fileChip(a feature.Attachment) {
	sz := v.size()
	ext := strings.ToUpper(strings.TrimPrefix(filepath.Ext(a.Name), "."))
	if ext == "" || len(ext) > 4 {
		ext = i18n.Peek("rich.file")
	}
	ui.Row().Key("chat-file:"+a.ID).Label(a.Name).Tooltip(a.Path).Style(
		s.Height(32), s.MaxWidth(260), s.Padding(0, 10), s.Gap(6), s.Radius(8), s.Align(s.Center),
		s.Background(v.color(inset)), s.BorderWidth(1), s.BorderColor(v.color(line)),
	).Children(func() {
		ui.Text(ext).Style(s.NoShrink(true), s.FontSize(sz.Meta), s.FontWeight(s.Semibold), s.TextColor(v.color(subtle)))
		ui.Text(a.Name).Style(s.Shrink(1), s.MinWidth(0), s.SingleLine(true), s.FontSize(sz.Meta), s.TextColor(v.color(ink)))
	})
}
