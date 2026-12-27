package bots

import (
	"context"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"time"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"

	"rove-native/internal/attach"
	"rove-native/internal/i18n"
	"rove-native/internal/kit"
)

const (
	chatMaxFiles     = 5
	chatFileText     = 32000
	chatTextFileSize = 256 * 1024
)

type chatFile struct {
	ID    int
	Name  string
	Path  string
	Kind  string
	Mime  string
	Bytes int
	Thumb ui.ImageSource
	done  chan struct{}
}

func (m *Model) chatAddFile(key, name, mime string, data []byte) {
	c := chatOf(m)
	c.fileSeq++
	f := &chatFile{ID: c.fileSeq, Name: name, Mime: mime, Bytes: len(data), done: make(chan struct{})}
	if strings.HasPrefix(mime, "image/") {
		if bm, err := ui.DecodeBitmapScaled(data, 128); err == nil {
			f.Thumb = bm
		}
	}
	c.files[key] = append(c.files[key], f)
	c.bump()
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 120*time.Second)
		defer cancel()
		path, kind, err := attach.Put(ctx, func(ctx context.Context, op string, args, out any) error { return m.do(ctx, op, args, out) }, "", name, mime, data)
		m.post(func() {
			if err != nil {
				c.files[key] = slices.DeleteFunc(c.files[key], func(o *chatFile) bool { return o == f })
				m.chatToast("error", kit.ErrorText(err))
			} else {
				f.Path, f.Kind = path, kind
			}
			close(f.done)
			c.bump()
		})
	}()
}

func (m *Model) chatAttachPaths(key string, paths []string) {
	for _, path := range paths {
		if path == "" {
			continue
		}
		info, err := os.Stat(path)
		if err != nil {
			m.chatToast("error", kit.ErrorText(err))
			continue
		}
		name := filepath.Base(path)
		if info.Size() > attach.MaxBytes {
			m.chatToast("error", chatFill(i18n.Peek("bots.filesBig"), "names", name))
			continue
		}
		go func() {
			data, err := attach.ReadFile(path)
			m.post(func() {
				if err != nil {
					m.chatToast("error", kit.ErrorText(err))
					return
				}
				m.chatAddFile(key, name, attach.Mime(name, data), data)
			})
		}()
	}
}

func (m *Model) chatPaste(key string) bool {
	png, files := attach.Clipboard()
	switch {
	case len(files) > 0:
		m.chatAttachPaths(key, files)
	case len(png) > 0:
		m.chatAddFile(key, "pasted-image.png", "image/png", png)
	default:
		return false
	}
	return true
}

func (m *Model) chatPickFiles(key string) {
	go func() {
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{Multiple: true})
		m.post(func() {
			if err != nil {
				m.chatToast("error", kit.ErrorText(err))
				return
			}
			m.chatAttachPaths(key, paths)
		})
	}()
}

func chatFileScope(files []*chatFile) string {
	var shut, big, cut []string
	room := chatFileText
	for _, f := range files {
		switch {
		case f.Kind == "image" || f.Kind == "pdf" || strings.HasPrefix(f.Mime, "image/"):
			shut = append(shut, f.Name)
		case f.Bytes > chatTextFileSize:
			big = append(big, f.Name)
		default:
			if f.Bytes > room {
				cut = append(cut, f.Name)
			}
			room -= f.Bytes
		}
	}
	var out []string
	if len(shut) > 0 {
		out = append(out, chatFill(i18n.T("bots.filesShut"), "names", strings.Join(shut, ", ")))
	}
	if len(big) > 0 {
		out = append(out, chatFill(i18n.T("bots.filesBig"), "names", strings.Join(big, ", ")))
	}
	if len(cut) > 0 {
		out = append(out, chatFill(i18n.T("bots.filesLong"), "kb", "32", "names", strings.Join(cut, ", ")))
	}
	return strings.Join(out, " ")
}

func (v *chatScreen) attachments() {
	app, m := v.app, v.m
	c := chatOf(m)
	key := v.draftKey()
	ui.Dynamic(func() {
		c.track()
		files := c.files[key]
		if len(files) == 0 {
			return
		}
		ui.Row().Style(s.Width(s.Fill), s.Gap(8), s.Wrap(true), s.Padding(8, 12, 4, 12), s.Align(s.Center)).Children(func() {
			for _, f := range files {
				ui.Row().Key(v.key("file:"+itoa(f.ID))).Style(
					s.Gap(6), s.Align(s.Center), s.Padding(4, 4, 4, 8), s.Radius(8), s.MaxWidth(220),
					s.Background(func() s.Color { return app.Palette.Get().Inset }),
				).Children(func() {
					switch {
					case f.Thumb != nil:
						ui.Image(func() ui.ImageSource { return f.Thumb }).Fit(ui.Cover).Style(s.Width(32), s.Height(32), s.Radius(6))
					case f.Path == "":
						ui.Spinner()
					default:
						chatMark(app, chatLinkSVG, 14, chatMute(app))
					}
					chatText(app, kit.Type(app).Meta, chatInk(app), kit.Fixed(f.Name), s.SingleLine(true), s.MinWidth(0), s.Shrink(1))
					if f.Path == "" && f.Thumb != nil {
						ui.Spinner()
					}
					kit.IconButton(app, kit.IconButtonProps{Key: v.key("file-remove:" + itoa(f.ID)), Icon: "close", Size: 22, IconSize: 12,
						Label: func() string { return chatFill(i18n.T("bots.fileRemove"), "name", f.Name) },
						OnClick: func() {
							c.files[key] = slices.DeleteFunc(c.files[key], func(o *chatFile) bool { return o == f })
							c.bump()
						}})
				})
			}
		})
	})
}
