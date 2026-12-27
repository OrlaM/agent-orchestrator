package faults

import (
	"log"
	"runtime/debug"
)

func RecoverBackground() {
	if rec := recover(); rec != nil {
		log.Printf("daemon background panic: %v\n%s", rec, debug.Stack())
		panic(rec)
	}
}
