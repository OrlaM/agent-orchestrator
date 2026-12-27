package daemon

import (
	stderrors "errors"
	"runtime"
	"strings"
	"testing"
)

// TestConvertedErrorCarriesCreationStack checks a production error built in
// this package records the function that created it.
func TestConvertedErrorCarriesCreationStack(t *testing.T) {
	err := func() error {
		return stabilizeWorkingDirectory("")
	}()
	var st interface{ StackTrace() []uintptr }
	if !stderrors.As(err, &st) || len(st.StackTrace()) == 0 {
		t.Fatalf("error %v has no creation stack", err)
	}
	frame, _ := runtime.CallersFrames(st.StackTrace()).Next()
	if got := frame.Function; !strings.HasSuffix(got, "stabilizeWorkingDirectory") {
		t.Fatalf("innermost frame = %q, want stabilizeWorkingDirectory", got)
	}
}
