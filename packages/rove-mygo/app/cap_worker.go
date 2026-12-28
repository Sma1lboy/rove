package main

/*
#include "worker.h"
*/
import "C"

import (
	"encoding/json"
	"log"
	"os"
	"unsafe"
)

var workerThreads = capability{
	name: "worker",
	host: map[string]func(string){"worker": workerOp},
}

func workerOp(arg string) {
	var q struct {
		ID   int
		Do   string
		Name string
		Data string
	}
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		log.Print("worker: ", err)
		return
	}
	switch q.Do {
	case "start":
		dir, name := C.CString(os.Getenv("ROVE_MYGO_JS")), C.CString(q.Name)
		defer C.free(unsafe.Pointer(dir))
		defer C.free(unsafe.Pointer(name))
		C.wkStart(C.int(q.ID), dir, name)
		log.Printf("worker %d: %s started", q.ID, q.Name)
	case "post":
		data := C.CString(q.Data)
		defer C.free(unsafe.Pointer(data))
		C.wkPost(C.int(q.ID), data)
	case "stop":
		C.wkStop(C.int(q.ID))
		log.Printf("worker %d: stopped", q.ID)
	}
}
