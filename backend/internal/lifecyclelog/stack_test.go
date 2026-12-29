package lifecyclelog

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
		var log *Log
		return log.InstallCrashOutput()
	}()
	var st interface{ StackTrace() []uintptr }
	if !stderrors.As(err, &st) || len(st.StackTrace()) == 0 {
		t.Fatalf("error %v has no creation stack", err)
	}
	frame, _ := runtime.CallersFrames(st.StackTrace()).Next()
	if got := frame.Function; !strings.HasSuffix(got, "(*Log).InstallCrashOutput") {
		t.Fatalf("innermost frame = %q, want (*Log).InstallCrashOutput", got)
	}
}
