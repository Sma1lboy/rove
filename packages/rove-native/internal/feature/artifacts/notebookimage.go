package artifacts

import (
	"encoding/base64"
	"errors"
	"net/url"
	"path"
	"strings"

	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"
	"rove-native/internal/editorui"
	"rove-native/internal/kit"
)

// decodeDataURL reads an image out of a data: URL; w and h are its pixels, 0 when
// it says none (SVG).
func decodeDataURL(src string) (img ui.ImageSource, w, h int, err error) {
	head, data, ok := strings.Cut(src, ",")
	if !ok || !strings.HasPrefix(head, "data:") {
		return nil, 0, 0, errors.New("not a data URL")
	}
	var raw []byte
	if strings.Contains(head, ";base64") {
		raw, err = base64.StdEncoding.DecodeString(data)
	} else {
		var text string
		text, err = url.PathUnescape(data)
		raw = []byte(text)
	}
	if err != nil {
		return nil, 0, 0, err
	}
	return decodeImage(strings.HasPrefix(head, "data:image/svg+xml"), raw)
}

func decodeImage(svg bool, raw []byte) (ui.ImageSource, int, int, error) {
	if svg {
		img, err := ui.ParseSVG(raw)
		if err != nil {
			return nil, 0, 0, err
		}
		return img, 0, 0, nil
	}
	bm, err := ui.DecodeBitmap(raw)
	if err != nil {
		return nil, 0, 0, err
	}
	w, h := bm.Size()
	return bm, w, h, nil
}

// loadImage resolves a markdown cell's picture: inline data, an attachment, or a
// file beside the notebook. Nothing is fetched from the network.
func (v *notebookView) loadImage(attachments map[string]string) func(string) (ui.ImageSource, error) {
	app, taskID, book := v.app, v.taskID, v.path
	return func(src string) (ui.ImageSource, error) {
		if name, ok := strings.CutPrefix(src, "attachment:"); ok {
			if plain, err := url.PathUnescape(name); err == nil && attachments[name] == "" {
				name = plain
			}
			src = attachments[name]
		}
		if strings.HasPrefix(src, "data:") {
			img, _, _, err := decodeDataURL(src)
			return img, err
		}
		ref, err := url.Parse(src)
		if err != nil || ref.Scheme != "" || ref.Host != "" || ref.Path == "" || path.IsAbs(ref.Path) {
			return nil, errors.New("not a file beside the notebook")
		}
		file := path.Join(path.Dir(book), ref.Path)
		if file == ".." || strings.HasPrefix(file, "../") {
			return nil, errors.New("outside the workspace")
		}
		reply, err := readWholeFile(app, taskID, file)
		if err != nil {
			return nil, err
		}
		raw, err := base64.StdEncoding.DecodeString(reply.Base64)
		if err != nil {
			return nil, err
		}
		img, _, _, err := decodeImage(strings.HasSuffix(strings.ToLower(file), ".svg"), raw)
		return img, err
	}
}

func (v *notebookView) markdownOptions(attachments map[string]string) *markdown.Options {
	return &markdown.Options{Theme: v.markdownTheme(), LoadImage: v.loadImage(attachments)}
}

// picture is an image output; a click shows it large.
func (v *notebookView) picture(out nbOutput, label string) {
	app := v.app
	sz := kit.Type(app)
	img, w, h, err := decodeDataURL(out.src)
	if err != nil {
		ui.Text(tr("notebook.imageFailed")).Style(s.FontSize(sz.Meta), s.TextColor(func() s.Color { return editorui.ErrorInk(app) }))
		return
	}
	if out.hasSize {
		w, h = out.width, out.height
	}
	if w <= 0 || h <= 0 {
		w, h = 320, 240
	}
	open := ui.NewSignal(false)
	source := func() ui.ImageSource { return img }
	el := ui.Image(source).Fit(ui.Contain)
	el.Label(label)
	el.Style(s.Width(float32(w)), s.MaxWidth(s.Percent(100)), s.AspectRatio(float32(w)/float32(h)),
		s.Radius(8), s.Cursor(s.CursorPointer))
	switch out.backdrop {
	case "light":
		el.Style(s.Background(s.RGB(255, 255, 255)))
	case "dark":
		el.Style(s.Background(s.RGB(0, 0, 0)))
	}
	el.OnClick(func() { open.Set(true) })
	kit.Dialog(open, func(panel ui.Element) {
		panel.Label(label).Style(s.Width(s.Percent(90)), s.Height(s.Percent(85)), s.Padding(12))
		panel.Children(func() {
			large := ui.Image(source).Fit(ui.Contain)
			large.Label(label)
			large.Style(s.Width(s.Fill), s.Grow(1), s.MinHeight(0))
			large.OnClick(func() { open.Set(false) })
		})
	})
}
