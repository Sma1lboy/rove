package main

/*
#include "mic.h"
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"log"
	"os"
	"unsafe"
)

var microphone = capability{
	name: "mic",
	host: map[string]func(string){"mic": micOp},
}

// Checks never open a real microphone.
var micFake = os.Getenv("ROVE_MYGO_QUIET") != ""

func micOp(arg string) {
	var q struct {
		ID     int
		Do     string
		Device string
	}
	if err := json.Unmarshal([]byte(arg), &q); err != nil {
		log.Print("mic: ", err)
		return
	}
	switch q.Do {
	case "list":
		C.micList(C.int(q.ID), flag(micFake))
	case "start":
		device := C.CString(q.Device)
		defer C.free(unsafe.Pointer(device))
		C.micStart(C.int(q.ID), device, flag(micFake))
	case "stop":
		log.Printf("mic %d: stop", q.ID)
		C.micStop(C.int(q.ID))
	}
}

//export micReply
func micReply(ask C.int, kind, text *C.char) {
	k, v := C.GoString(kind), C.GoString(text)
	if k != "devices" {
		log.Printf("mic %d: %s %s", int(ask), k, v)
	}
	send(map[string]any{"t": "mic", "id": int(ask), "k": k, "v": v})
}

//export micBlock
func micBlock(id C.int, samples unsafe.Pointer, size C.int) {
	data := base64.StdEncoding.EncodeToString(C.GoBytes(samples, size))
	send(map[string]any{"t": "mic", "id": int(id), "k": "data", "v": data})
}
