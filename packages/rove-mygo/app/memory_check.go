//go:build automation

package main

/*
#include "js_thread.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"os"
	"runtime"
	"runtime/pprof"
)

// What check/memory.ts reads each minute. JavaScriptCore's numbers arrive in
// the log, a line of their own (heapC).
func init() {
	merge("memory check", hostOps, map[string]func(string){
		"memory": func(string) {
			onWindow(func() {
				var m runtime.MemStats
				runtime.ReadMemStats(&m)
				b, _ := json.Marshal(map[string]any{
					"goInuse": m.HeapInuse, "goLive": m.HeapAlloc, "goIdle": m.HeapIdle - m.HeapReleased, "goSys": m.Sys - m.HeapReleased,
					"goObjects": m.HeapObjects, "goCollections": m.NumGC, "goroutines": runtime.NumGoroutine(), "frames": frames,
					"tables": map[string]int{
						"nodes": len(nodes), "styles": len(styles), "raws": len(raws), "layers": len(layers), "svgs": len(svgs),
						"watched": len(watched), "later": len(later), "floats": len(floats), "loops": len(loops), "spots": len(spots),
						"players": len(players), "playing": len(playing), "transitions": len(transitions), "selectables": len(selectables),
						"rasters": len(rasters), "pictures": len(loaded), "inline pictures": len(inline), "webs": len(webs),
					},
				})
				js("globalThis.__memory=" + string(b))
			})
			C.heapC()
		},
		"memory-trim": func(string) { trim() },
		"memory-profile": func(path string) {
			onWindow(func() {
				runtime.GC()
				f, err := os.Create(path)
				if err != nil {
					log.Print(err)
					return
				}
				defer f.Close()
				pprof.WriteHeapProfile(f)
			})
		},
	})
}
