package main

import (
	"encoding/base64"
	"log"
	"net/url"
	"strings"

	"github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
)

var imagery = capability{
	name: "images",
	ops: map[string]func(*node, []any){
		"g": func(n *node, o []any) { n.setSVG(o[2].(string)) },
		"i": func(n *node, o []any) {
			if im := loadImage(o[2].([]any)[0].(string)); im != nil {
				n.img.Set(im)
			}
		},
	},
	kinds: map[string]kind{
		"svg": {createVector, func(n *node, _ string, st style.Attr) {
			n.el = ui.Icon(func() *ui.SVG { return n.svg.Get() }).Style(st)
		}},
		"svgi": {createVector, func(n *node, _ string, st style.Attr) {
			n.el = ui.Image(func() ui.ImageSource { return n.svg.Get() }).Element.Style(st)
		}},
		"svgr": {func(n *node) {
			createBitmap(n)
			n.ras = &raster{}
			rasters[n.id] = n
		}, mountBitmap},
		"img": {createBitmap, mountBitmap},
	},
	frame: rasterFrame,
	drop:  func(id int) { delete(rasters, id) },
}

func createVector(n *node) { n.svg = ui.NewSignal[*ui.SVG](nil) }
func createBitmap(n *node) { n.img = ui.NewSignalFunc[ui.ImageSource](nil, nil) }

func mountBitmap(n *node, _ string, st style.Attr) {
	n.el = ui.Image(func() ui.ImageSource { return n.img.Get() }).Element.Style(st)
}

func (n *node) setSVG(src string) {
	if n.ras != nil {
		n.ras.src = src
		if n.on {
			n.el.Repaint()
		}
		return
	}
	if svgs[src] == nil {
		g, err := ui.ParseSVG([]byte(src))
		if err != nil {
			log.Print("svg: ", err, " ", src[:min(len(src), 200)])
			return
		}
		svgs[src] = g
	}
	n.svg.Set(svgs[src])
}

// loaded has the pictures of blob: URLs, until the page lets go of them.
var loaded = map[string]ui.ImageSource{}

// inline saves decoding a data: URL again. An element has its picture itself,
// so any of these can go.
var inline = map[string]ui.ImageSource{}

const mostInline = 64

func loadImage(src string) ui.ImageSource {
	if im, ok := loaded[src]; ok {
		return im
	}
	if im, ok := inline[src]; ok {
		return im
	}
	head, body, ok := strings.Cut(src, ",")
	if !ok || !strings.HasPrefix(head, "data:") {
		return nil
	}
	var b []byte
	if strings.Contains(head, "base64") {
		b, _ = base64.StdEncoding.DecodeString(body)
	} else {
		t, _ := url.PathUnescape(body)
		b = []byte(t)
	}
	if len(inline) >= mostInline {
		clear(inline)
	}
	if strings.Contains(head, "svg") {
		if g, err := ui.ParseSVG(b); err == nil {
			inline[src] = g
		}
	} else if m, err := ui.DecodeBitmap(b); err == nil {
		inline[src] = m
	}
	return inline[src]
}
