package session

import (
	"context"
	"errors"
	"fmt"
	"os/exec"
	"runtime"
	"testing"
	"time"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/observe/faults"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	sessionmanager "github.com/aoagents/agent-orchestrator/backend/internal/session_manager"
	"github.com/aoagents/agent-orchestrator/backend/internal/telemetrymeta"
)

func killedProcessError(t *testing.T) error {
	t.Helper()
	if runtime.GOOS == "windows" {
		t.Skip("requires POSIX signal semantics")
	}
	err := exec.Command("sh", "-c", "kill -9 $$").Run()
	if err == nil || err.Error() != "signal: killed" {
		t.Fatalf("killed process error = %v, want signal: killed", err)
	}
	return err
}

// A git or agent process killed by the spawn's expired deadline returns its
// own error, not context.DeadlineExceeded; under an expired context both are
// timeouts, and without one they keep their stage's code.
func TestKilledStagesUnderAnExpiredBudgetAreSpawnTimeouts(t *testing.T) {
	expired, cancel := context.WithDeadline(context.Background(), time.Now().Add(-time.Second))
	defer cancel()
	stages := map[string]error{
		"git worktree killed": fmt.Errorf("spawn w-1: %w: git worktree add: %w", sessionmanager.ErrWorkspaceCreate, killedProcessError(t)),
		"ACP peer disconnected": fmt.Errorf("spawn w-1: %w: initialize: %w", sessionmanager.ErrChatController,
			errors.New(`request failed: {"error":"peer disconnected before response"}`)),
	}
	wantLive := map[string]string{"git worktree killed": "WORKSPACE_CREATE_FAILED", "ACP peer disconnected": "CHAT_CONTROLLER_FAILED"}
	for name, stageErr := range stages {
		relabelled := sessionmanager.RelabelSpawnTimeout(stageErr, expired)
		var apiErr *apierr.Error
		if !errors.As(toSpawnAPIError(relabelled), &apiErr) || apiErr.Code != "SPAWN_TIMEOUT" {
			t.Errorf("%s under an expired budget = %v, want SPAWN_TIMEOUT", name, toSpawnAPIError(relabelled))
		}
		if _, cause := sessionmanager.ClassifySpawnFailure(relabelled, sessionmanager.SpawnTraceFacts{}); cause != "timeout" {
			t.Errorf("%s cause = %q, want timeout", name, cause)
		}
		live := sessionmanager.RelabelSpawnTimeout(stageErr, context.Background())
		if !errors.As(toSpawnAPIError(live), &apiErr) || apiErr.Code != wantLive[name] {
			t.Errorf("%s with a live budget = %v, want %s", name, toSpawnAPIError(live), wantLive[name])
		}
	}
}

type gitStderrError struct{ cause string }

func (e gitStderrError) Error() string        { return "git worktree add: exit status 128" }
func (e gitStderrError) FailureCause() string { return e.cause }

func TestModelRefusalTheCLICallerTypedIsNotADaemonFault(t *testing.T) {
	for _, tc := range []struct {
		name    string
		surface domain.RequestSurface
		effort  string
		fault   bool
	}{
		{"cli typed", domain.RequestSurfaceCLI, "turbo", false},
		{"cli inherited", domain.RequestSurfaceCLI, "", true},
		{"app picker", domain.RequestSurfaceDesktop, "high", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			st := newFakeStore()
			st.projects["mer"] = domain.ProjectRecord{ID: "mer"}
			svc := NewWithDeps(Deps{Manager: &fakeCommander{spawnErr: fmt.Errorf("spawn: %w", ports.ErrUnsupportedEffort)}, Store: st})
			ctx := telemetrymeta.WithSurface(context.Background(), tc.surface)

			_, _, _, err := svc.Spawn(ctx, ports.SpawnConfig{ProjectID: "mer", Harness: domain.HarnessCodex,
				AgentConfig: ports.AgentConfig{Effort: tc.effort}, EffortOverride: tc.effort != ""})
			var apiErr *apierr.Error
			if !errors.As(err, &apiErr) || apiErr.Code != "UNSUPPORTED_EFFORT" {
				t.Fatalf("err = %v, want UNSUPPORTED_EFFORT", err)
			}
			if got := faults.IsFault(apiErr.Code, err); got != tc.fault {
				t.Fatalf("IsFault = %v, want %v", got, tc.fault)
			}
			if !errors.Is(err, ports.ErrUnsupportedEffort) {
				t.Fatal("the refusal lost its cause")
			}
		})
	}
}
