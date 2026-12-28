package main

import (
	"log"

	s "github.com/egoist/mygo/style"
)

type kind struct {
	create func(n *node)
	mount  func(n *node, flags string, style s.Attr)
}

type capability struct {
	name  string
	host  map[string]func(arg string)
	ops   map[string]func(n *node, o []any)
	kinds map[string]kind
	frame func()
	drop  func(id int)
	start func()
	quit  func()
}

var capabilities []capability

func allCapabilities() []capability {
	return []capability{
		core,
		boxes,
		imagery,
		textInput,
		pointerInput,
		keyboardInput,
		focusing,
		selection,
		editing,
		clipboard,
		attachments,
		webviews,
		animation,
		media,
		workerThreads,
		katex,
		terminals,
		network,
		storage,
		windowState,
		visibility,
		pageHistory,
		database,
		notification,
		digest,
		accessibility,
		latency,
		repaints,
	}
}

var (
	hostOps   = map[string]func(string){}
	nodeOps   = map[string]func(*node, []any){}
	nodeKinds = map[string]kind{}
)

func register() {
	capabilities = allCapabilities()
	for _, c := range capabilities {
		merge(c.name, hostOps, c.host)
		merge(c.name, nodeOps, c.ops)
		merge(c.name, nodeKinds, c.kinds)
	}
}

func merge[V any](owner string, into, from map[string]V) {
	for k, v := range from {
		if _, taken := into[k]; taken {
			log.Fatalf("%s: %q is registered twice", owner, k)
		}
		into[k] = v
	}
}

func onHost(name, arg string) {
	if op := hostOps[name]; op != nil {
		op(arg)
		return
	}
	log.Printf("no host operation %q", name)
}

func each(do func(c capability)) {
	for _, c := range capabilities {
		do(c)
	}
}
