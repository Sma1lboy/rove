// Package webview owns the shared MyGo WebView creation and teardown used
// by features that show pages beside the native UI (browser tabs, PDF and
// audio previews). It only remembers the window and calls NewWebView /
// Destroy on it; feature-specific page setup stays in each feature.
package webview

import (
	"errors"
	"sync"

	"github.com/egoist/mygo"
)

// ErrNoWindow is returned when no window is attached yet.
var ErrNoWindow = errors.New("webview: no window attached")

// Host binds WebViews to one window. The zero value is ready to use.
type Host struct {
	mu      sync.Mutex
	win     *mygo.Window
	hooked  bool
	onClose func()
}

// Attach remembers win as the window for new WebViews and binds onClosed to
// its close once. A nil win keeps the previously attached window; the result
// is the bound window or nil when none is known yet.
func (h *Host) Attach(win *mygo.Window, onClosed func()) *mygo.Window {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.win == nil && win != nil {
		h.win = win
	}
	if h.win != nil && !h.hooked {
		h.hooked = true
		if onClosed != nil {
			h.win.OnClosed(onClosed)
		}
	}
	return h.win
}

// Window is the attached window, or nil.
func (h *Host) Window() *mygo.Window {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.win
}

// New creates a WebView in the attached window.
func (h *Host) New(opts mygo.WebViewOptions) (*mygo.WebView, error) {
	win := h.Window()
	if win == nil {
		return nil, ErrNoWindow
	}
	return win.NewWebView(opts)
}

// Destroy closes a WebView and its page; nil and already destroyed views
// are ignored.
func (h *Host) Destroy(v *mygo.WebView) {
	if v == nil || v.IsDestroyed() {
		return
	}
	v.Destroy()
}
