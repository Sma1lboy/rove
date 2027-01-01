package main

import (
	"encoding/json"
	"log"
	"os"
	"path/filepath"
	"strings"

	"github.com/egoist/mygo"
)

func startPage() {
	name := "demo.js"
	if os.Getenv("ROVE_MYGO_URL") != "" {
		name = "live.js"
	}
	script, err := os.ReadFile(filepath.Join(os.Getenv("ROVE_MYGO_JS"), name))
	if err != nil {
		log.Fatal(err)
	}
	onWindow(func() {
		z := ctx.Size().Peek()
		globals := map[string]any{
			"__dark":         os.Getenv("ROVE_MYGO_DARK") != "" || mygo.Theme.IsDark(),
			"__shell":        bundled,
			"__store":        json.RawMessage(storeLoad()),
			"__size":         []float32{float32(z.Width), float32(z.Height)},
			"__url":          os.Getenv("ROVE_MYGO_URL"),
			"__query":        os.Getenv("ROVE_MYGO_QUERY"),
			"__lang":         locale(),
			"__reduceMotion": reduceMotion(),
			"__pageMotion":   os.Getenv("ROVE_MYGO_PAGE_MOTION") != "",
		}
		if latOn {
			globals["__lat"] = []any{}
		}
		if countRepaints {
			globals["__whyOn"] = true
		}
		b, _ := json.Marshal(globals)
		js("Object.assign(globalThis," + string(b) + ")")
		js(string(script))
		jsOpen()
	})
}

func afterFrame() {
	began := upMS()
	frames++
	if !batched {
		bareFrames++
	}
	batched = false
	tellMoved()
	each(func(c capability) {
		if c.frame != nil {
			c.frame()
		}
	})
	latSince("after", began, "")
}

func tellMoved() {
	var l [][]any
	for id, n := range watched {
		if !n.on || !n.el.Valid() {
			continue
		}
		b := n.el.Bounds()
		var sx, sy float32
		if strings.Contains(n.kind, "s") && n.kids != nil {
			sx, sy, _, _, _ = engineScroll(engine(), nodeID(n.el))
		}
		moved := sx != n.sx || sy != n.sy
		if b.W != n.w || b.H != n.h || moved {
			n.w, n.h, n.sx, n.sy = b.W, b.H, sx, sy
			l = append(l, []any{id, b.W, b.H, sx, sy, moved})
		}
	}
	if l != nil {
		send(map[string]any{"t": "geo", "l": l})
	}
}

func reduceMotion() bool {
	switch os.Getenv("ROVE_MYGO_MOTION") {
	case "less":
		return true
	case "full":
		return false
	}
	return mygo.Theme.Preferences().ReduceMotion
}
