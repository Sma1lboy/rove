package kit

import (
	"time"

	"github.com/egoist/mygo/ui"
)

// Toast shows msg like rove-web's toast: kind is "", "success" or "error", and
// the same message already showing is renewed rather than stacked. UI thread.
func Toast(ctx *ui.Context, kind, msg string) {
	if ctx == nil || msg == "" {
		return
	}
	ctx.AddToast(ui.Toast{ID: kind + "\x00" + msg, Type: kind, Title: msg})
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

func ToastSticky(ctx *ui.Context, id, msg string) {
	if ctx == nil || msg == "" {
		return
	}
	ctx.AddToast(ui.Toast{ID: id, Title: msg, Timeout: -1})
}
