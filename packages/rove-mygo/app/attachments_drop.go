package main

import (
	"time"

	"github.com/egoist/mygo/ui"
)

var dropLeaving bool

var dropAt ui.Point

var dropSaid struct {
	node int
	when time.Time
}

func takeDrops(el ui.Element) {
	el.OnFileDragOver(filesOver).OnFileDragMove(filesMoved).OnFileDrop(filesDropped)
}

// A drop arrives as "no longer over" then the files, so leaving waits a turn.
func filesOver(on bool) {
	dropLeaving = !on
	if on {
		return
	}
	ctx.Post(func() {
		if dropLeaving {
			dropLeaving, dropSaid.node = false, 0
			send(map[string]any{"t": "file-drag", "k": "leave", "x": -1, "y": -1})
		}
	})
}

func filesMoved(at ui.Point) {
	dropAt = at
	node := hit(root.Peek(), at.X, at.Y)
	if node == dropSaid.node && time.Since(dropSaid.when) < 50*time.Millisecond {
		return
	}
	dropSaid.node, dropSaid.when = node, time.Now()
	send(map[string]any{"t": "file-drag", "k": "over", "i": node, "x": at.X, "y": at.Y})
}

func filesDropped(paths []string) {
	dropLeaving, dropSaid.node = false, 0
	at := dropAt
	node := hit(root.Peek(), at.X, at.Y)
	go func() {
		files := handOver(paths)
		win.Update(func() {
			sendWait(map[string]any{"t": "file-drag", "k": "drop", "i": node, "x": at.X, "y": at.Y, "files": files})
		})
	}()
}
