package session

import (
	"context"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/aoagents/agent-orchestrator/backend/internal/domain"
	"github.com/aoagents/agent-orchestrator/backend/internal/httpd/apierr"
)

func registrationFixture(t *testing.T, files ...string) (*Service, *fakeStore, string) {
	t.Helper()
	dataDir := t.TempDir()
	dir := filepath.Join(dataDir, "artifacts", "mer-1")
	for _, rel := range files {
		path := filepath.Join(dir, filepath.FromSlash(rel))
		if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, []byte("x"), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	st := newFakeStore()
	st.sessions["mer-1"] = domain.SessionRecord{ID: "mer-1", ProjectID: "p", Metadata: domain.SessionMetadata{ArtifactDir: dir}}
	return NewWithDeps(Deps{Store: st, DataDir: dataDir}), st, dir
}

func TestRegisterArtifactsReportsWhatStaysUnlisted(t *testing.T) {
	svc, st, dir := registrationFixture(t, "brand.html", "draft.md", "assets/a.png", "assets/b.png")

	got, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{filepath.Join(dir, "brand.html")})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(got.Registered, []string{"brand.html"}) || got.OtherFiles != 3 || !slices.Equal(got.OtherRootFiles, []string{"draft.md"}) {
		t.Fatalf("registration = %+v", got)
	}
	if paths := st.artifacts["mer-1"]; !slices.Equal(paths, []string{"brand.html"}) {
		t.Fatalf("stored paths = %v", paths)
	}
}

func TestRegisterArtifactsRegistersNothingUnlessEveryPathIsValid(t *testing.T) {
	svc, st, _ := registrationFixture(t, "brand.html")

	_, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{"brand.html", "gone.md"})
	var apiErr *apierr.Error
	if !errors.As(err, &apiErr) || apiErr.Code != "ARTIFACT_FILE_NOT_FOUND" {
		t.Fatalf("err = %v", err)
	}
	if paths := st.artifacts["mer-1"]; len(paths) != 0 {
		t.Fatalf("stored paths = %v, want none", paths)
	}
}

func TestRegisterArtifactsRefusesPathsOutsideTheDirectory(t *testing.T) {
	svc, _, _ := registrationFixture(t, "brand.html")

	_, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{"../other/secret.md"})
	var apiErr *apierr.Error
	if !errors.As(err, &apiErr) || apiErr.Code != "ARTIFACT_PATH_OUTSIDE_DIR" {
		t.Fatalf("err = %v", err)
	}
}

func TestRegisterArtifactsAcceptsAPathAfterManyRenames(t *testing.T) {
	svc, st, _ := registrationFixture(t, "brand-v2.html")
	renamed := make([]string, 2*domain.MaxArtifactRegistrationPaths)
	for i := range renamed {
		renamed[i] = fmt.Sprintf("renamed-%d.html", i)
	}
	st.artifacts = map[domain.SessionID][]string{"mer-1": renamed}

	if _, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{"brand-v2.html"}); err != nil {
		t.Fatalf("rows left by renamed files refused a new path: %v", err)
	}
	if paths := st.artifacts["mer-1"]; !slices.Contains(paths, "brand-v2.html") {
		t.Fatalf("stored paths = %v", paths)
	}
}

func TestGetMarksRegisteredArtifactFiles(t *testing.T) {
	svc, st, _ := registrationFixture(t, "brand.html", "assets/a.png")
	st.artifacts = map[domain.SessionID][]string{"mer-1": {"brand.html", "renamed-away.html"}}

	sess, err := svc.Get(context.Background(), "mer-1")
	if err != nil {
		t.Fatal(err)
	}
	if len(sess.ArtifactFiles) != 2 {
		t.Fatalf("files = %+v, want every file", sess.ArtifactFiles)
	}
	for _, file := range sess.ArtifactFiles {
		if file.Registered != (file.Path == "brand.html") {
			t.Errorf("%s registered = %v", file.Path, file.Registered)
		}
	}
}

func TestRegisterArtifactsReadsARelativePathFromTheSubfolderTheShellIsIn(t *testing.T) {
	svc, st, dir := registrationFixture(t, "screens/index.html", "screens/shot.png")

	got, err := svc.RegisterArtifacts(context.Background(), "mer-1", filepath.Join(dir, "screens"), []string{"index.html", "screens/shot.png"})
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"screens/index.html", "screens/shot.png"}
	if !slices.Equal(got.Registered, want) || !slices.Equal(st.artifacts["mer-1"], want) {
		t.Fatalf("registered %v, stored %v, want %v", got.Registered, st.artifacts["mer-1"], want)
	}
}

func TestRegisterArtifactsIgnoresAWorkingDirectoryOutsideTheArtifactDirectory(t *testing.T) {
	svc, st, _ := registrationFixture(t, "brand.html")
	worktree := t.TempDir()
	if err := os.WriteFile(filepath.Join(worktree, "brand.html"), []byte("y"), 0o600); err != nil {
		t.Fatal(err)
	}

	if _, err := svc.RegisterArtifacts(context.Background(), "mer-1", worktree, []string{"brand.html"}); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(st.artifacts["mer-1"], []string{"brand.html"}) {
		t.Fatalf("stored %v", st.artifacts["mer-1"])
	}
}

func TestRegisterArtifactsErrorsNameTheArtifactDirectory(t *testing.T) {
	svc, _, dir := registrationFixture(t, "brand.html")
	where := filepath.ToSlash(dir)

	for reference, want := range map[string][]string{
		"/etc/passwd": {"ARTIFACT_PATH_OUTSIDE_DIR", where, "Copy or move the file there"},
		"missing.md":  {"ARTIFACT_FILE_NOT_FOUND", where, "from the current folder"},
	} {
		_, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{reference})
		var apiErr *apierr.Error
		if !errors.As(err, &apiErr) || apiErr.Code != want[0] {
			t.Fatalf("%q: err = %v", reference, err)
		}
		for _, part := range want[1:] {
			if !strings.Contains(apiErr.Message, part) {
				t.Errorf("%q: message %q lacks %q", reference, apiErr.Message, part)
			}
		}
		if strings.Contains(apiErr.Message, "quotes") {
			t.Errorf("%q: message %q suggests quoting", reference, apiErr.Message)
		}
	}
}

func TestRegisterArtifactsSuggestsQuotingAPathCutOffAtASpace(t *testing.T) {
	dataDir := filepath.Join(t.TempDir(), "Jane Doe", ".ao", "data")
	dir := filepath.Join(dataDir, "artifacts", "mer-1")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		t.Fatal(err)
	}
	st := newFakeStore()
	st.sessions["mer-1"] = domain.SessionRecord{ID: "mer-1", ProjectID: "p", Metadata: domain.SessionMetadata{ArtifactDir: dir}}
	svc := NewWithDeps(Deps{Store: st, DataDir: dataDir})
	cut := dir[:strings.Index(dir, " Doe")]

	_, err := svc.RegisterArtifacts(context.Background(), "mer-1", "", []string{cut, "Doe/.ao/data/artifacts/mer-1/report.html"})
	var apiErr *apierr.Error
	if !errors.As(err, &apiErr) || apiErr.Code != "ARTIFACT_PATH_OUTSIDE_DIR" || !strings.Contains(apiErr.Message, "put quotes around a path that contains spaces") {
		t.Fatalf("err = %v", err)
	}
}
