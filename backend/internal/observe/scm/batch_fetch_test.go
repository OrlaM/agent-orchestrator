package scm

import (
	"context"
	"errors"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
)

func TestBatchFetchErrorCountsPerObservationFailures(t *testing.T) {
	failed := []ports.SCMObservation{{Fetched: true}, {Error: ports.ErrSCMNotFound}, {Error: context.DeadlineExceeded}}
	if err := batchFetchError(nil, failed); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("err = %v, want the per-observation failure", err)
	}
	if err := batchFetchError(nil, failed[:2]); err != nil {
		t.Fatalf("a not-found PR counted as a failed request: %v", err)
	}
}
