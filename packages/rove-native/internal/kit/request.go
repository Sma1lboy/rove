package kit

import (
	"context"
	"time"

	"rove-native/internal/state"
)

// Call sends one request and waits. Never call it on the UI thread.
func Call(app *state.App, timeout time.Duration, op string, args, out any) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	return app.Client.Request(ctx, op, args, out)
}

// Go sends one request off the UI thread and runs done, if any, back on it.
func Go[T any](app *state.App, timeout time.Duration, op string, args any, done func(T, error)) {
	go func() {
		var out T
		err := Call(app, timeout, op, args, &out)
		if done != nil {
			app.Post(func() { done(out, err) })
		}
	}()
}
