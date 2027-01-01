package main

/*
#include "history_travel.h"
*/
import "C"

//export travel
func travel(by C.int) { send(map[string]any{"t": "travel", "by": int(by)}) }

var pageHistory = capability{
	name:  "history",
	start: func() { C.watchTravel() },
}
