package dictation

import (
	"runtime"
	"strconv"
	"strings"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
	"rove-native/internal/state"
)

var DefaultKey = func() ui.KeyCode {
	if runtime.GOOS == "darwin" {
		return ui.CodeSuperRight
	}
	return ui.CodeAltRight
}()

func KeyCode(app *state.App) ui.KeyCode {
	if key := Signal(app).Get().Key; key != 0 {
		return ui.KeyCode(key)
	}
	return DefaultKey
}

func KeyName(code ui.KeyCode) string {
	mac := runtime.GOOS == "darwin"
	side := func(key, name string) string {
		return strings.ReplaceAll(i18n.T("dictation."+key), "{key}", name)
	}
	pick := func(onMac, other string) string {
		if mac {
			return onMac
		}
		return other
	}
	switch code {
	case ui.CodeSuperLeft:
		return side("left", pick("⌘", "Win"))
	case ui.CodeSuperRight:
		return side("right", pick("⌘", "Win"))
	case ui.CodeAltLeft:
		return side("left", pick("⌥", "Alt"))
	case ui.CodeAltRight:
		return side("right", pick("⌥", "Alt"))
	case ui.CodeControlLeft:
		return side("left", "Ctrl")
	case ui.CodeControlRight:
		return side("right", "Ctrl")
	case ui.CodeShiftLeft:
		return side("left", "Shift")
	case ui.CodeShiftRight:
		return side("right", "Shift")
	case ui.CodeSpace:
		return "Space"
	case ui.CodeTab:
		return "Tab"
	case ui.CodeEnter:
		return "Enter"
	case ui.CodeCapsLock:
		return "CapsLock"
	case ui.CodeBackquote:
		return "Backquote"
	case ui.CodeDigit0:
		return "0"
	}
	switch {
	case code >= ui.CodeKeyA && code <= ui.CodeKeyZ:
		return string(rune('A' + int(code-ui.CodeKeyA)))
	case code >= ui.CodeDigit1 && code <= ui.CodeDigit9:
		return strconv.Itoa(1 + int(code-ui.CodeDigit1))
	case code >= ui.CodeF1 && code <= ui.CodeF12:
		return "F" + strconv.Itoa(1+int(code-ui.CodeF1))
	case code >= ui.CodeF13 && code <= ui.CodeF24:
		return "F" + strconv.Itoa(13+int(code-ui.CodeF13))
	}
	return "#" + strconv.Itoa(int(code))
}

func init() {
	i18n.Register("dictation",
		map[string]string{"dictation.right": "右 {key}", "dictation.left": "左 {key}"},
		map[string]string{"dictation.right": "Right {key}", "dictation.left": "Left {key}"})
}
