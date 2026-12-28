package main

import (
	"log"
	"os"
	"time"
)

var (
	countRepaints = os.Getenv("ROVE_MYGO_REPAINTS") != ""
	frames        int
	bareFrames    int
	batched       bool
)

var repaints = capability{
	name: "repaints",
	start: func() {
		if countRepaints {
			go tellRepaints()
		}
	},
}

func tellRepaints() {
	drawn, bare := 0, 0
	for range time.Tick(10 * time.Second) {
		win.Update(func() {
			log.Printf("last 10 s: %d frames, %d of them without a batch; %d layers", frames-drawn, bareFrames-bare, len(floats))
			drawn, bare = frames, bareFrames
		})
		js(`__host("log","who repainted: "+__why())`)
	}
}
