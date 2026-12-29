package session

import (
	"context"
	"sync"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	sessionmanager "github.com/aoagents/agent-orchestrator/backend/internal/session_manager"
)

type asyncSpawnAttempts struct {
	mu   sync.Mutex
	open map[domain.SessionID]*autoSpawnAttempt
}

type provisionObserverSetter interface {
	SetProvisionObserver(sessionmanager.ProvisionObserver)
}

func (s *Service) observeProvision(ctx context.Context, rec domain.SessionRecord, state domain.SessionProvisionState, cause error) {
	switch state {
	case domain.SessionProvisionProvisioning:
		attempt := autoSpawnAttemptFrom(ctx)
		if attempt == nil {
			return
		}
		s.asyncSpawns.mu.Lock()
		if s.asyncSpawns.open == nil {
			s.asyncSpawns.open = make(map[domain.SessionID]*autoSpawnAttempt)
		}
		if s.asyncSpawns.open[rec.ID] == nil {
			s.asyncSpawns.open[rec.ID] = attempt
		}
		s.asyncSpawns.mu.Unlock()
	case domain.SessionProvisionReady, domain.SessionProvisionFailed:
		s.asyncSpawns.mu.Lock()
		attempt := s.asyncSpawns.open[rec.ID]
		delete(s.asyncSpawns.open, rec.ID)
		s.asyncSpawns.mu.Unlock()
		if attempt != nil {
			s.settleAutoSpawn(attempt, state == domain.SessionProvisionReady, cause)
		}
	}
}
