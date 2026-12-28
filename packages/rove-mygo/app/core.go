package main

import (
	"encoding/json"
	"log"
	"strconv"
	"strings"
)

var core = capability{
	name: "core",
	host: map[string]func(string){
		"ready":  func(string) { startPage() },
		"batch":  func(arg string) { commit(decode(json.RawMessage(arg))) },
		"sync":   syncLayout,
		"synced": func(string) { onWindow(func() { frameHeld.Store(false); ctx.ReleaseFrames() }) },
		"ack":    func(string) { acked() },
		"error":  func(arg string) { log.Print("script error: ", arg) },
		"log":    func(arg string) { log.Print("[js] ", arg) },
		"shown":  func(string) {},
	},
}

var quietOps = map[string]bool{"o": true, "lo": true, "v": true, "sel": true, "sc": true, "f": true, "ob": true, "c": true}

func decode(raw json.RawMessage) [][]any {
	began := upMS()
	var ops [][]any
	if err := json.Unmarshal(raw, &ops); err != nil {
		log.Fatal("cannot decode a batch: ", err)
	}
	latSince("decode", began, "")
	return ops
}

func commit(ops [][]any) {
	real := 0
	for _, o := range ops {
		if o[0] != "o" && o[0] != "lo" {
			real++
		}
	}
	if real > 20 {
		active()
	}
	asked := upMS()
	onWindow(func() {
		began := upMS()
		lat("main", asked, began, "")
		apply(ops)
		latSince("apply", began, strconv.Itoa(len(ops)))
		batched = true
		if len(later) > 0 {
			ctx.Post(settle)
		}
	})
}

func apply(ops [][]any) {
	for _, o := range ops {
		if o[0] == "S" {
			addStyle(num(o[1]), o[2].(map[string]any))
		}
	}
	for _, o := range ops {
		op := o[0].(string)
		if !quietOps[op] {
			shape++
		}
		switch op {
		case "S":
		case "root":
			root.Set(num(o[1]))
		case "n":
			create(num(o[1]), o)
		case "x":
			remove(num(o[1]))
		default:
			do := nodeOps[op]
			if n := nodes[num(o[1])]; do != nil && (n != nil || op == "f") {
				do(n, o)
			}
		}
	}
}

func create(id int, o []any) {
	n := newNode(id, o[2].(string))
	nodes[id] = n
	if len(o) > 3 {
		n.dress(num(o[3]))
	}
	if len(o) > 4 {
		n.runs.Set(toRuns(o[4]))
	}
}

func remove(id int) {
	n := nodes[id]
	if n == nil {
		return
	}
	n.land()
	delete(nodes, id)
	delete(watched, id)
	each(func(c capability) {
		if c.drop != nil {
			c.drop(id)
		}
	})
}

func settle() {
	began := upMS()
	engineLayout(engine())
	latSince("layout", began, "")
	l := later
	later = nil
	for _, fn := range l {
		fn()
	}
}

func syncLayout(arg string) {
	frameHeld.Store(true)
	ids, body, _ := strings.Cut(arg, " ")
	asked := strings.Split(ids, ",")
	if ops := decode(json.RawMessage(body)); len(ops) > 0 {
		commit(ops)
	}
	onWindow(func() {
		settle()
		out := make([][]float32, len(asked))
		for i, x := range asked {
			if id, part, ok := strings.Cut(x, ":"); ok {
				out[i] = textRects(whole(id), part)
			} else {
				out[i] = geometry(whole(id))
			}
		}
		b, _ := json.Marshal(out)
		jsAnswer(string(b))
	})
}

func onWindow(do func()) {
	win.Update(func() {
		if !win.IsDestroyed() {
			do()
		}
	})
}
