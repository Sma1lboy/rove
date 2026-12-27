package toolcard

import "rove-native/internal/feature"

func Register(r *feature.Registry) {
	r.AddTool(feature.ToolRenderer{Name: "*", View: view})
}
