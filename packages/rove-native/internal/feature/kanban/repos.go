package kanban

import "rove-native/internal/bridge"

func codeRepo(t bridge.TaskRow) bool {
	return !(t.Kind == "dir" && t.NoProject) && t.Connector != "bot" && t.Connector != "bot-chat"
}
