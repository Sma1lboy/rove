package newsession

import (
	"rove-native/internal/feature"
	"rove-native/internal/state"
)

// SavedSet and KeepSet are the model and effort last used with an engine, one
// memory for this page and the continue page.
func SavedSet(app *state.App, engine string) feature.EngineSet {
	pins := stateOf(app).savedSets[engine]
	return feature.EngineSet{Engine: engine, Model: pins.Model, Effort: pins.Effort}
}

func KeepSet(app *state.App, set feature.EngineSet) {
	if set.Engine == "" {
		return
	}
	s := stateOf(app)
	pins := setPins(engineSet{Engine: set.Engine, Model: set.Model, Effort: set.Effort})
	if pins.Model == "" && pins.Effort == "" {
		delete(s.savedSets, set.Engine)
	} else {
		s.savedSets[set.Engine] = pins
	}
	s.save()
}
