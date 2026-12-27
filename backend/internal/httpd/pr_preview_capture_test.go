package httpd

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/go-chi/chi/v5"

	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/controllers"
	"github.com/aoagents/agent-orchestrator/backend/internal/service/prpreview"
)

type failingPRPreview struct{ err error }

func (f failingPRPreview) Preview(context.Context, string) (prpreview.Preview, error) {
	return prpreview.Preview{}, f.err
}

func TestPRPreviewFailureStatus(t *testing.T) {
	for _, tc := range []struct {
		name       string
		err        error
		wantStatus int
	}{
		{name: "provider read failed", err: prpreview.ErrFetchFailed, wantStatus: http.StatusBadGateway},
		{name: "unexpected failure", err: context.DeadlineExceeded, wantStatus: http.StatusServiceUnavailable},
	} {
		t.Run(tc.name, func(t *testing.T) {
			router := chi.NewRouter()
			router.Route("/api/v1", (&controllers.PRPreviewController{Svc: failingPRPreview{err: tc.err}}).Register)
			rec := httptest.NewRecorder()
			router.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/pr-preview?url=https://github.com/o/r/pull/1", nil))
			if rec.Code != tc.wantStatus {
				t.Fatalf("status = %d, want %d", rec.Code, tc.wantStatus)
			}
		})
	}
}
