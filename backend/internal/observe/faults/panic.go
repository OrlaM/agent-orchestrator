package faults

import (
	"log"
	"runtime/debug"
)

// RecoverBackground logs a background goroutine panic with its stack, then re-panics.
func RecoverBackground() {
	if rec := recover(); rec != nil {
		log.Printf("daemon background panic: %v\n%s", rec, debug.Stack())
		panic(rec)
	}
}
