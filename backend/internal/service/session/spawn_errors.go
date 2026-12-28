package session

import (
	"context"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/errors"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/observe/faults"
	"github.com/aoagents/agent-orchestrator/backend/internal/ports"
	sessionmanager "github.com/aoagents/agent-orchestrator/backend/internal/session_manager"
	"github.com/aoagents/agent-orchestrator/backend/internal/telemetrymeta"
)

func withSpawnClassification(mapped, err error) error {
	var classified *sessionmanager.ClassifiedSpawnError
	var apiErr *apierr.Error
	if !errors.As(err, &classified) || !errors.As(mapped, &apiErr) {
		return mapped
	}
	clone := *apiErr
	clone.Cause = &sessionmanager.ClassifiedSpawnError{Err: apiErr.Cause, Step: classified.Step, Cause: classified.Cause}
	return &clone
}

// markTypedModelRefusal marks a model or effort refusal of a CLI request (the
// ao CLI or a script calling the API) as caller input when the request itself
// supplied the refused value: the caller typed it, so it is bad input, not a
// daemon fault. A value the start inherited from the project, or one the app's
// picker offered, stays reported.
func markTypedModelRefusal(ctx context.Context, cfg ports.SpawnConfig, mapped error) error {
	var apiErr *apierr.Error
	if !errors.As(mapped, &apiErr) {
		return mapped
	}
	switch {
	case apiErr.Code == "UNSUPPORTED_MODEL" && strings.TrimSpace(cfg.AgentConfig.Model) != "":
	case apiErr.Code == "UNSUPPORTED_EFFORT" && cfg.EffortOverride && strings.TrimSpace(cfg.AgentConfig.Effort) != "":
	default:
		return mapped
	}
	if surface, ok := telemetrymeta.SurfaceFromContext(ctx); !ok || surface != domain.RequestSurfaceCLI {
		return mapped
	}
	clone := *apiErr
	clone.Cause = callerInputError{cause: apiErr.Cause}
	return &clone
}

type callerInputError struct{ cause error }

func (e callerInputError) Error() string {
	if e.cause == nil {
		return faults.ErrCallerInput.Error()
	}
	return e.cause.Error()
}

func (e callerInputError) Unwrap() []error {
	if e.cause == nil {
		return []error{faults.ErrCallerInput}
	}
	return []error{faults.ErrCallerInput, e.cause}
}
