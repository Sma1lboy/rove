//go:build !darwin || ios

package theme

// DisableFontSmoothing is a no-op outside macOS; the other MyGo text engines
// have no font smoothing switch to turn off.
func DisableFontSmoothing() {}
