//go:build automation

package main

/*
#include "history_travel.h"
*/
import "C"

func init() {
	merge("history check", hostOps, map[string]func(string){"history-check": func(button string) {
		C.postMouseButton(C.int(atoi(button)))
	}})
}
