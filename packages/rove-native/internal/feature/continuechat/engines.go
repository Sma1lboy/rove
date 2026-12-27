package continuechat

import (
	"errors"
	"slices"

	"rove-native/internal/bridge"
)

// engineStartCodes are refusals after the session may already exist without its
// engine: sending again would open a second one. The engine menu itself is the
// composer's (feature.EnginePicker).
var engineStartCodes = []string{
	"SESSION_FAILED", "NOT_DELIVERED", "ENGINE_NOT_RUNNING", "ENGINE_LIMIT",
	"ENGINE_ADMISSION_BUSY", "ENGINE_ADMISSION_UNAVAILABLE",
}

func engineStartFailed(err error) bool {
	var api *bridge.APIError
	return errors.As(err, &api) && slices.Contains(engineStartCodes, api.Code)
}
