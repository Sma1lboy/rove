//go:build automation

package main

/*
#include "quiet.h"
*/
import "C"

import (
	"bufio"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"os"
	"strconv"
	"strings"
	"sync"

	_ "github.com/egoist/mygo/plugins/automation"
	"unsafe"
)

const evaluate = "(async()=>(%s))().then(value=>({value}),e=>({error:String(e?.stack??e)}))" +
	".then(r=>__host('evaluated','%d\\n'+JSON.stringify(r)))"

var (
	evalMu   sync.Mutex
	evalNext int
	evalWait = map[int]chan string{}
)

func init() {
	C.stayQuiet()
	latCovered = func() string {
		times := C.coveredTimes()
		defer C.free(unsafe.Pointer(times))
		return C.GoString(times)
	}
	merge("test port", hostOps, map[string]func(string){
		"evaluated": func(arg string) {
			id, value, _ := strings.Cut(arg, "\n")
			n, _ := strconv.Atoi(id)
			evalMu.Lock()
			reply := evalWait[n]
			delete(evalWait, n)
			evalMu.Unlock()
			if reply != nil {
				reply <- value
			}
		},
		"layers": func(path string) {
			onWindow(func() { layerDump(path) })
		},
	})
	if path := os.Getenv("ROVE_MYGO_EVAL"); path != "" {
		listener, err := net.Listen("unix", path)
		if err != nil {
			log.Fatal(err)
		}
		go func() {
			for {
				conn, err := listener.Accept()
				if err != nil {
					return
				}
				go serveEval(conn)
			}
		}()
	}
}

func serveEval(conn net.Conn) {
	defer conn.Close()
	lines := bufio.NewScanner(conn)
	lines.Buffer(nil, 64<<20)
	for lines.Scan() {
		var script string
		if json.Unmarshal(lines.Bytes(), &script) != nil {
			return
		}
		reply := make(chan string, 1)
		evalMu.Lock()
		evalNext++
		id := evalNext
		evalWait[id] = reply
		evalMu.Unlock()
		js(fmt.Sprintf(evaluate, script, id))
		fmt.Fprintln(conn, <-reply)
	}
}
