package connectors

import (
	"bytes"
	"encoding/base64"
	"errors"
	"image"
	_ "image/gif"
	_ "image/jpeg"
	"image/png"
	"io"
	"os"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"golang.org/x/image/draw"
	_ "golang.org/x/image/webp"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
	"rove-native/internal/kit"
	"rove-native/internal/state"
)

const (
	inboxLogoSide    = 128
	inboxLogoMaxFile = 10 << 20
)

var inboxIconChoices = []string{"inbox", "bell", "alert-triangle", "chart", "hammer", "git-pull-request", "robot", "mail"}

// inboxLogos caches channel logos by content hash; UI thread only.
var inboxLogos = map[string]ui.ImageSource{}

// inboxLogo is the channel's own logo, fetched once; nil until it arrives.
func (m *model) inboxLogo(hash string) ui.ImageSource {
	if src, ok := inboxLogos[hash]; ok {
		return src
	}
	inboxLogos[hash] = nil
	go func() {
		var reply struct {
			Image string `json:"image"`
		}
		err := m.call("inbox.logo", map[string]any{"hash": hash}, &reply, 15*time.Second)
		m.ui(func() {
			if err != nil {
				delete(inboxLogos, hash)
				return
			}
			if src, err := icons.DecodeDataURL(reply.Image); err == nil {
				inboxLogos[hash] = src
				m.updateInbox(func(*inboxView) {})
			}
		})
	}()
	return nil
}

// inboxMark draws a channel's icon: a built-in name, "logo:<hash>", or a just
// picked data URL.
func inboxMark(app *state.App, m *model, icon *string, size float32) {
	name := "inbox"
	if icon != nil {
		name = *icon
	}
	var src ui.ImageSource
	if hash, ok := strings.CutPrefix(name, "logo:"); ok {
		src = m.inboxLogo(hash)
		name = "inbox"
	} else if strings.HasPrefix(name, "data:") {
		if img, err := icons.DecodeDataURL(name); err == nil {
			src = img
		}
	}
	if src != nil {
		ui.Image(func() ui.ImageSource { return src }).Fit(ui.Contain).Style(s.Width(size), s.Height(size), s.NoShrink(true))
		return
	}
	for _, known := range inboxIconChoices {
		if known == name {
			markIcon(app, name, size)
			return
		}
	}
	markIcon(app, "inbox", size)
}

func inboxIconField(app *state.App, m *model, value *ui.Signal[string], busy *ui.Signal[bool], errSig *ui.Signal[string], open *ui.Signal[bool], key string) {
	inboxField(app, i18n.T("connectors.inboxIcon"), func() {
		ui.Dynamic(func() {
			_ = m.Inbox.Get()
			selected := value.Get()
			own := strings.HasPrefix(selected, "logo:") || strings.HasPrefix(selected, "data:")
			ui.Row().Style(s.Width(s.Fill), s.Wrap(true), s.Gap(4), s.Align(s.Center)).Children(func() {
				for _, id := range inboxIconChoices {
					choiceButton(app, key+":"+id, i18n.T("connectors.inboxIcons."+id), selected == id, busy.Get(),
						func() { value.Set(id) }, func() { markIcon(app, id, 16) })
				}
				choiceButton(app, key+":logo", i18n.T("connectors.inboxLogo"), own, busy.Get(),
					func() { m.inboxPickLogo(value, errSig, open) },
					func() {
						if own {
							inboxMark(app, m, &selected, 16)
							return
						}
						markIcon(app, "photo", 16)
					})
			})
		})
		kit.Note(app, i18n.T("connectors.inboxLogoNote"))
	})
}

func (m *model) inboxPickLogo(value, errSig *ui.Signal[string], open *ui.Signal[bool]) {
	go func() {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
			Filters: []mygo.FileFilter{{Name: "Images", Extensions: []string{"png", "jpg", "jpeg", "webp", "gif"}}},
		})
		if err != nil || len(paths) == 0 {
			return
		}
		logo, err := inboxReadLogo(paths[0])
		m.ui(func() {
			if !open.Peek() {
				return
			}
			if err != nil {
				errSig.Set(i18n.Peek("connectors.inboxLogoBad"))
				return
			}
			errSig.Set("")
			value.Set(logo)
		})
	}()
}

// inboxReadLogo fits the picture into a transparent square PNG data URL, as
// rove-web's readIconFile does.
func inboxReadLogo(path string) (string, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, inboxLogoMaxFile+1))
	if err != nil {
		return "", err
	}
	bad := errors.New("not a usable picture")
	if len(data) > inboxLogoMaxFile {
		return "", bad
	}
	cfg, _, err := image.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width < 1 || cfg.Height < 1 || cfg.Width > 8192 || cfg.Height > 8192 {
		return "", bad
	}
	src, _, err := image.Decode(bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	longest := max(cfg.Width, cfg.Height)
	w, h := max(1, cfg.Width*inboxLogoSide/longest), max(1, cfg.Height*inboxLogoSide/longest)
	dst := image.NewRGBA(image.Rect(0, 0, inboxLogoSide, inboxLogoSide))
	at := image.Pt((inboxLogoSide-w)/2, (inboxLogoSide-h)/2)
	draw.CatmullRom.Scale(dst, image.Rectangle{Min: at, Max: at.Add(image.Pt(w, h))}, src, src.Bounds(), draw.Over, nil)
	var out bytes.Buffer
	if err := png.Encode(&out, dst); err != nil {
		return "", err
	}
	return "data:image/png;base64," + base64.StdEncoding.EncodeToString(out.Bytes()), nil
}
