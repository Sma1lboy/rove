package newsession

import (
	"maps"
)

func findEngine(rows []engineRow, id string) *engineRow {
	for i := range rows {
		if rows[i].ID == id {
			return &rows[i]
		}
	}
	return nil
}

func hasEngine(rows []engineRow, id string) bool {
	return id != "" && findEngine(rows, id) != nil
}

func (s *session) localOffered() []engineRow {
	return offeredEngines(s.engines.Get(), "")
}

func (s *session) shownEnginesState() (rows []engineRow, missing map[string]bool, engineID string, remote bool) {
	local := offeredEngines(s.engines.Get(), "")
	picked := s.enginePicked.Get()
	pref := s.preferred.Get()
	base := ""
	if picked != "" && hasEngine(local, picked) {
		base = picked
	}
	if base == "" {
		base = defaultEngineID(local, pref)
	}
	machine := s.machine.Get()
	if machine != "" && s.engineThere.Get() {
		there := s.remoteEngines.Get()[machine]
		rows, missing = enginesThere(local, there)
		usable := make([]engineRow, 0, len(rows))
		for _, e := range rows {
			if !missing[e.ID] {
				usable = append(usable, e)
			}
		}
		wanted := picked
		if wanted == "" {
			wanted = pref
		}
		known := ""
		for _, cand := range []string{wanted, base} {
			if hasEngine(usable, cand) {
				known = cand
				break
			}
		}
		if known == "" && len(usable) > 0 {
			known = usable[0].ID
		}
		engine := known
		if len(there) == 0 && picked != "" {
			engine = picked
		}
		if engine == "" {
			engine = base
		}
		return rows, missing, engine, true
	}
	return local, nil, base, false
}

func (s *session) engineSetOf(id string) engineSet {
	rows, _, _, _ := s.shownEnginesState()
	var engine *engineRow
	if e := findEngine(rows, id); e != nil {
		engine = e
	} else if e := findEngine(offeredEngines(s.engines.Get(), ""), id); e != nil {
		engine = e
	}
	begins, ok := s.setsPicked.Get()[id]
	if !ok {
		begins = s.savedSets[id]
	}
	return fitSet(engine, engineSet{Engine: id, Model: begins.Model, Effort: begins.Effort})
}

func (s *session) updateEngineSet(id string, mutate func(engineSet) engineSet) {
	cur := s.engineSetOf(id)
	want := mutate(cur)
	rows, _, _, _ := s.shownEnginesState()
	var engine *engineRow
	if e := findEngine(rows, id); e != nil {
		engine = e
	} else if e := findEngine(offeredEngines(s.engines.Peek(), ""), id); e != nil {
		engine = e
	}
	fitted := fitSet(engine, engineSet{Engine: id, Model: want.Model, Effort: want.Effort})
	next := maps.Clone(s.setsPicked.Get())
	if next == nil {
		next = map[string]enginePins{}
	}
	next[id] = setPins(fitted)
	s.setsPicked.Set(next)
}

func (s *session) rememberEngineSets(ids []string) {
	for _, id := range ids {
		if id == "" {
			continue
		}
		set := s.engineSetOf(id)
		pins := setPins(set)
		if pins.Model == "" && pins.Effort == "" {
			delete(s.savedSets, id)
		} else {
			s.savedSets[id] = pins
		}
	}
}

func (s *session) rememberPreferred(id string) {
	if id == "" {
		return
	}
	s.preferred.Set(id)
}

func (s *session) shellActive() bool {
	return s.shellOn.Get() && s.machine.Get() == ""
}

func (s *session) remoteMachineName(machine string) string {
	for _, row := range s.machines.Peek() {
		if row.Alias == machine {
			if row.HostLabel != "" {
				return row.HostLabel
			}
			return row.Alias
		}
	}
	return machine
}
