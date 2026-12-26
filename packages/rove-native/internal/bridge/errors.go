package bridge

import "errors"

func ErrorText(err error) string {
	if err == nil {
		return ""
	}
	var api *APIError
	if errors.As(err, &api) && api.Message != "" {
		return api.Message
	}
	return err.Error()
}

func NotConnected(err error) bool {
	var api *APIError
	if errors.As(err, &api) {
		return api.Code == "NOT_CONNECTED"
	}
	return errors.Is(err, ErrNotConnected) || errors.Is(err, ErrLostMidway)
}

func Uncertain(err error) bool {
	if errors.Is(err, ErrLostMidway) {
		return true
	}
	var api *APIError
	if errors.As(err, &api) {
		switch api.Code {
		case "BAD_RESULT", "PARTIAL_FANOUT":
			return true
		case "NOT_CONNECTED":
			return api.Sent
		}
	}
	return false
}
