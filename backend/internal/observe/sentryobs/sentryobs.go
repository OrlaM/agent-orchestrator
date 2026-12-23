package sentryobs

import (
	"context"
	"github.com/aoagents/agent-orchestrator/backend/internal/errors"
	"github.com/aoagents/agent-orchestrator/backend/internal/telemetrymeta"
	"log"
	sqlite3 "modernc.org/sqlite"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"runtime/debug"
	"strings"
)

func SetPlan(string) {}

var safeRequestID = regexp.MustCompile(`^[A-Za-z0-9]{10}-\d{6,}$`)

func RequestIDTag(id string) string {
	id = id[strings.LastIndexByte(id, '/')+1:]
	if !safeRequestID.MatchString(id) {
		return ""
	}
	return id
}
func ShouldCaptureStatus(status int) bool {
	return status >= http.StatusInternalServerError && status != http.StatusServiceUnavailable
}
func CaptureError(context.Context, error, map[string]string, string, telemetrymeta.SafeRoute, telemetrymeta.FailureSite) {
}
func CaptureErrorAsync(context.Context, error, map[string]string, string, telemetrymeta.SafeRoute, telemetrymeta.FailureSite) {
}
func CapturePanic(context.Context, map[string]string, string, telemetrymeta.SafeRoute, telemetrymeta.FailureSite) {
}

func RecoverBackground() {
	if rec := recover(); rec != nil {
		log.Printf("daemon background panic: %v\n%s", rec, debug.Stack())
		panic(rec)
	}
}

func Area(err error, code string) string {
	switch {
	case code == "WORKSPACE_GIT_READ_FAILED":
		return "git"
	case strings.HasPrefix(code, "AGENT_AUTH_"), strings.HasPrefix(code, "RUNTIME_"), strings.HasPrefix(code, "SPAWN_"):
		return "agent"
	}
	var sqliteErr *sqlite3.Error
	if errors.As(err, &sqliteErr) {
		return "db"
	}
	var opErr *net.OpError
	var dnsErr *net.DNSError
	var urlErr *url.Error
	if errors.As(err, &opErr) || errors.As(err, &dnsErr) || errors.As(err, &urlErr) {
		return "network"
	}
	return ""
}
