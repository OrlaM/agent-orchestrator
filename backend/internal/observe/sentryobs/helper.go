package sentryobs

import (
	"context"
	"github.com/aoagents/agent-orchestrator/backend/internal/observe/helpererrors"
)

func CaptureHelperRecord(context.Context, helpererrors.Record) {}
