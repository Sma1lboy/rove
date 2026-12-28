package main

/*
#include <time.h>
static double upMS() { return clock_gettime_nsec_np(CLOCK_UPTIME_RAW) / 1e6; }
*/
import "C"

import (
	"fmt"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

var latency = capability{name: "latency", host: map[string]func(string){"lat": latOp}}

var latPath = os.Getenv("ROVE_MYGO_LATENCY")

var latOn = latPath != ""

var latMu sync.Mutex

var latBuf strings.Builder

var latCovered = func() string { return "" }

var latReq = map[string]float64{}

var latID = regexp.MustCompile(`^\{"id":(\d+)`)

func upMS() float64 { return float64(C.upMS()) }

func lat(name string, a, b float64, note string) {
	if latOn {
		latMu.Lock()
		fmt.Fprintf(&latBuf, "%s\t%.3f\t%.3f\t%s\n", name, a, b, note)
		latMu.Unlock()
	}
}

func latSince(name string, a float64, note string) {
	if latOn {
		lat(name, a, upMS(), note)
	}
}

func latSent(m string) {
	if !latOn {
		return
	}
	t := upMS()
	if x := latID.FindStringSubmatch(m); x != nil {
		latMu.Lock()
		latReq[x[1]] = t
		latMu.Unlock()
	}
	lat("sent", t, t, m[:min(len(m), 90)])
}

func latGot(m string) {
	if !latOn {
		return
	}
	t := upMS()
	if x := latID.FindStringSubmatch(m); x != nil {
		latMu.Lock()
		a, ok := latReq[x[1]]
		delete(latReq, x[1])
		latMu.Unlock()
		if ok {
			lat("backend", a, t, x[1])
		}
	}
	lat("received", t, t, m[:min(len(m), 90)])
}

func latOp(arg string) {
	k, body, _ := strings.Cut(arg, "\n")
	switch k {
	case "goal":
		t := upMS()
		onWindow(func() { lat("goal", t, upMS(), body) })
	case "spans":
		latMu.Lock()
		latBuf.WriteString(body)
		latMu.Unlock()
	case "task":
		latMu.Lock()
		latBuf.WriteString("task\t" + body + "\n")
		latMu.Unlock()
	case "dump":
		latMu.Lock()
		s := fmt.Sprintf("clock\t%.3f\t%.3f\t\n", upMS(), float64(time.Now().UnixNano())/1e6) + latCovered() + latBuf.String()
		latBuf.Reset()
		latMu.Unlock()
		os.WriteFile(latPath+"~", []byte(s), 0o600)
		os.Rename(latPath+"~", latPath)
	}
}
