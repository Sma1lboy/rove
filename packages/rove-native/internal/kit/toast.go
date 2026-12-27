package kit

import (
	"time"

	"github.com/egoist/mygo/ui"
)

// Toast shows msg like rove-web's toast: kind is "", "success" or "error", and
// the same message already showing is renewed rather than stacked. UI thread.
func Toast(ctx *ui.Context, kind, msg string, timeout ...time.Duration) {
	if ctx == nil || msg == "" {
		return
	}
	t := ui.Toast{ID: kind + "\x00" + msg, Type: kind, Title: msg}
	if len(timeout) > 0 {
		t.Timeout = timeout[0]
	}
	ctx.AddToast(t)
}

// ToastError is Toast for a failed request.
func ToastError(ctx *ui.Context, err error) { Toast(ctx, "error", ErrorText(err)) }

// ToastAction is Toast with a button, shown twice as long.
func ToastAction(ctx *ui.Context, kind, msg, label string, run func()) {
	if ctx == nil || msg == "" {
		return
	}
	ctx.AddToast(ui.Toast{ID: kind + "\x00" + msg, Type: kind, Title: msg, Action: label, OnAction: run, Timeout: 8 * time.Second})
}
