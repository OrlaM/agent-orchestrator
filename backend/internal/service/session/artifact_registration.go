package session

import (
	"cmp"
	"context"
	"path/filepath"
	"strings"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/errors"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
	"github.com/aoagents/agent-orchestrator/backend/internal/sessionartifacts"
)

// ArtifactRegistration is the outcome of RegisterArtifacts. OtherFiles counts
// the session's files that are not registered; OtherRootFiles names those at
// the root of the artifact directory, the ones most likely to be a deliverable
// the agent has not registered yet.
type ArtifactRegistration struct {
	Registered     []string
	OtherFiles     int
	OtherRootFiles []string
}

// RegisterArtifacts registers the files or bundle directories at references as
// the session's deliverables. Each is an absolute path in the session's
// artifact directory or a path relative to it. workingDir, when set, is the
// folder the agent's shell ran ao artifact add in: a relative reference is
// read from there when that folder is inside the artifact directory (see
// sessionartifacts.FromWorkingDir). Nothing is registered unless every
// reference is valid. Registering a path again changes nothing.
func (s *Service) RegisterArtifacts(ctx context.Context, id domain.SessionID, workingDir string, references []string) (ArtifactRegistration, error) {
	rec, err := s.GetRecord(ctx, id)
	if err != nil {
		return ArtifactRegistration{}, err
	}
	dir := cmp.Or(rec.Metadata.ArtifactDir, sessionartifacts.Dir(s.dataDir, id))
	paths := make([]string, 0, len(references))
	registrations := make([]domain.SessionArtifactRegistration, 0, len(references))
	for _, reference := range references {
		registration, err := sessionartifacts.Registrable(dir, sessionartifacts.FromWorkingDir(dir, workingDir, reference))
		if err != nil {
			return ArtifactRegistration{}, registrationError(dir, reference, err)
		}
		paths = append(paths, registration.Path)
		registrations = append(registrations, registration)
	}
	registered, found, err := s.store.AddSessionArtifacts(ctx, id, registrations, s.clock())
	if err != nil {
		return ArtifactRegistration{}, err
	}
	if !found {
		// Deleted since its record was read above.
		return ArtifactRegistration{}, apierr.NotFound("SESSION_NOT_FOUND", "Unknown session")
	}
	files, err := sessionartifacts.ListRegistered(ctx, dir, registered)
	// Sent before a failed listing returns: the registration itself went through.
	if err != nil {
		return ArtifactRegistration{}, errors.Errorf("list artifacts of %s: %w", id, err)
	}
	result := ArtifactRegistration{Registered: paths, OtherRootFiles: []string{}}
	for _, file := range files {
		if file.Registered {
			continue
		}
		result.OtherFiles++
		if !strings.Contains(file.Path, "/") {
			result.OtherRootFiles = append(result.OtherRootFiles, file.Path)
		}
	}
	return result, nil
}

// UnregisterArtifact forgets one registered path, after the user deleted it.
func (s *Service) UnregisterArtifact(ctx context.Context, id domain.SessionID, path string) error {
	return s.store.RemoveSessionArtifact(ctx, id, path)
}

// registrationError tells the agent why reference was refused and names the
// artifact directory, so its next try can put the file there or point at it.
func registrationError(dir, reference string, err error) error {
	where := "the session's artifact directory, " + filepath.ToSlash(dir)
	switch {
	case errors.Is(err, sessionartifacts.ErrOutsideDir):
		message := reference + " is not in " + where + ". Copy or move the file there, then run ao artifact add again."
		if sessionartifacts.SplitAtSpace(dir, reference) {
			message += " The path looks cut off at a space: put quotes around a path that contains spaces."
		}
		return apierr.Invalid("ARTIFACT_PATH_OUTSIDE_DIR", message, nil)
	case errors.Is(err, sessionartifacts.ErrNotFound):
		return apierr.NotFound("ARTIFACT_FILE_NOT_FOUND", reference+" does not exist in "+where+
			". A relative path is read from that directory, or from the current folder when that folder is inside it.")
	case errors.Is(err, sessionartifacts.ErrNotRegistrable):
		return apierr.Invalid("ARTIFACT_NOT_REGISTRABLE", reference+" is not a file or a bundle directory.", nil)
	}
	return err
}
