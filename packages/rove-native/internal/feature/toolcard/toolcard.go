package toolcard

import "rove-native/internal/feature"

func Register(r *feature.Registry) {
	for _, name := range aliasNames() {
		r.AddTool(feature.ToolRenderer{Name: name, View: view})
	}
	r.AddTool(feature.ToolRenderer{Name: "mcp__", View: view})
}
