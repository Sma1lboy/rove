// Package kit holds the small pieces every feature shares. Features reuse or
// extend these instead of keeping a local copy.
package kit

import (
	"context"
	"errors"

	"rove-native/internal/bridge"
	"rove-native/internal/i18n"
)

// ErrorText is what the UI shows for a failed request: the server's message
// (as rove-web does), else its code.
func ErrorText(err error) string {
	if err == nil {
		return ""
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		switch {
		case api.Code == "NOT_CONNECTED":
			return i18n.Peek("kit.notConnected")
		case api.Message != "":
			return api.Message
		}
		return api.Code
	}
	if errors.Is(err, context.DeadlineExceeded) {
		return i18n.Peek("kit.timeout")
	}
	return err.Error()
}

// ErrorCode is the bridge error code, or "".
func ErrorCode(err error) string {
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code
	}
	return ""
}

// Offline reports that the bridge connection was the failure.
func Offline(err error) bool { return ErrorCode(err) == "NOT_CONNECTED" }

// Uncertain reports that a write may or may not have happened. Never retry one
// of these automatically.
func Uncertain(err error) bool {
	if bridge.Uncertain(err) {
		return true
	}
	var api *bridge.APIError
	if errors.As(err, &api) {
		return api.Code == "UNCONFIRMED" || api.Code == "NOT_CONNECTED" && api.Sent
	}
	return errors.Is(err, context.DeadlineExceeded)
}
