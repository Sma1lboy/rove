package newsession

import (
	"context"
	"log"
	"maps"
	"slices"
	"strings"
	"time"

	"rove-native/internal/i18n"
	"rove-native/internal/icons"
)

func (s *session) resync() {
	go s.loadEngines()
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	var machinesReply struct {
		Machines  []machineRow `json:"machines"`
		Sandboxes []string     `json:"sandboxes"`
	}
	machinesErr := s.request(ctx, "machines.list", nil, &machinesReply)
	cancel()
	if machinesErr == nil {
		s.dispatch(func() {
			s.machines.Set(machinesReply.Machines)
			s.sandboxes.Set(machinesReply.Sandboxes)
			s.loadedMachines.Set(true)
			s.pruneMachines()
		})
	} else {
		log.Printf("[rove-native] machines.list: %v", machinesErr)
	}
	s.dispatch(func() {
		s.repProbed = map[string]bool{}
		s.engProbed = map[string]bool{}
		s.syncGen.Set(s.syncGen.Peek() + 1)
	})
	s.loadRepos()
	s.loadHome()
	s.loadGithub()
}

func (s *session) loadEngines() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Engines   []engineRow `json:"engines"`
		Preferred string      `json:"preferred"`
	}
	if err := s.request(ctx, "engines.list", nil, &reply); err != nil {
		log.Printf("[rove-native] engines.list: %v", err)
		return
	}
	prepareEngines(reply.Engines)
	s.dispatch(func() {
		s.engines.Set(reply.Engines)
		s.loadedEngines.Set(true)
		if s.preferred.Peek() == "" && reply.Preferred != "" {
			s.preferred.Set(reply.Preferred)
		}
		s.markDirty()
	})
}

func prepareEngines(rows []engineRow) {
	for i := range rows {
		e := &rows[i]
		if e.Name == "" {
			e.Name = e.ID
		}
		if e.Icon != nil {
			icon := icons.ParseEngineIcon(e.Icon)
			e.SVG, e.Img = icon.SVG, icon.Img
		}
	}
}

func (s *session) loadRepos() {
	ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
	defer cancel()
	var reply struct {
		Repos []string `json:"repos"`
	}
	if err := s.request(ctx, "repos.list", nil, &reply); err != nil {
		log.Printf("[rove-native] repos.list: %v", err)
		return
	}
	s.dispatch(func() {
		s.reposSaved.Set(reply.Repos)
		s.loadedRepos.Set(true)
		s.probeRepos(s.repoPicked.Peek())
	})
}

func (s *session) loadHome() {
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	var reply fsListing
	if err := s.request(ctx, "fs.subdirs", map[string]any{"path": "~/"}, &reply); err != nil {
		log.Printf("[rove-native] fs.subdirs: %v", err)
		return
	}
	if reply.Home != "" {
		s.dispatch(func() { s.home.Set(reply.Home) })
	}
}

func (s *session) loadGithub() {
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	var reply struct {
		Repos  []githubRepo `json:"repos"`
		Reason string       `json:"reason"`
	}
	if err := s.request(ctx, "github.repos", nil, &reply); err != nil {
		s.dispatch(func() { s.github.Set(githubRepos{Loaded: true}) })
		return
	}
	s.dispatch(func() { s.github.Set(githubRepos{Repos: reply.Repos, Loaded: true}) })
}

func (s *session) pruneMachines() {
	m := s.machine.Peek()
	if m != "" {
		found := false
		for _, row := range s.machines.Peek() {
			if row.Alias == m {
				found = true
				break
			}
		}
		if !found {
			s.machine.Set("")
			s.remotePick.Set(remotePickState{})
			s.remoteBase.Set("")
		}
	}
	if s.sandbox.Peek() && !slices.Contains(s.sandboxes.Peek(), "e2b") {
		s.sandbox.Set(false)
	}
	if s.autoMachine.Peek() && len(s.machines.Peek()) == 0 && len(s.sandboxes.Peek()) == 0 {
		s.autoMachine.Set(false)
	}
}

func (s *session) probeRepos(paths []string) {
	for _, p := range paths {
		if p == "" || s.probed[p] {
			continue
		}
		s.probed[p] = true
		path := p
		go func() {
			ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
			defer cancel()
			var res probeResult
			err := s.request(ctx, "repo.probe", map[string]any{"path": path}, &res)
			s.dispatch(func() {
				if err != nil {
					delete(s.probed, path)
					return
				}
				s.setProbe(path, res)
			})
		}()
	}
}

func (s *session) probeRemote(machine, path string) {
	if machine == "" || path == "" {
		return
	}
	key := machine + "\x00" + path
	if s.probed[key] {
		return
	}
	s.probed[key] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var res probeResult
		err := s.request(ctx, "repo.probe", map[string]any{"machine": machine, "path": path}, &res)
		s.dispatch(func() {
			if err != nil {
				delete(s.probed, key)
				return
			}
			s.setProbe(key, res)
		})
	}()
}

func (s *session) setProbe(key string, res probeResult) {
	next := maps.Clone(s.probes.Peek())
	if next == nil {
		next = map[string]probeResult{}
	}
	next[key] = res
	s.probes.Set(next)
}

func (s *session) ensureRemoteMachine(machine string) {
	if machine == "" {
		s.ensureRemoteRepos("local")
		return
	}
	s.ensureRemoteRepos(machine)
	s.ensureRemoteEngines(machine)
}

func (s *session) ensureRemoteRepos(machine string) {
	if machine == "" || s.repProbed[machine] {
		return
	}
	s.repProbed[machine] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
		defer cancel()
		var reply struct {
			Repos   []remoteRepo `json:"repos"`
			Reason  string       `json:"reason"`
			Message string       `json:"message"`
		}
		state := remoteRepoList{Loaded: true}
		if err := s.request(ctx, "machines.repos", map[string]any{"machine": machine}, &reply); err != nil {
			state.Failed = startErrorText(err)
		} else {
			state.Repos = reply.Repos
			state.Reason = reply.Reason
			state.Message = reply.Message
		}
		s.dispatch(func() {
			next := maps.Clone(s.repoLists.Peek())
			if next == nil {
				next = map[string]remoteRepoList{}
			}
			next[machine] = state
			s.repoLists.Set(next)
			s.applyCarry(machine, state, next)
			s.applySeedPick()
		})
	}()
}

func (s *session) applyCarry(machine string, state remoteRepoList, all map[string]remoteRepoList) {
	if s.carryFrom == "" {
		return
	}
	from := s.carryFrom
	fromState, okFrom := all[from]
	if from == machine || !okFrom || !fromState.Loaded || !state.Loaded {
		return
	}
	if repoListProblem(fromState) != "" || repoListProblem(state) != "" {
		s.carryFrom = ""
		s.carryRef = ""
		return
	}
	if !s.remotePick.Peek().Set {
		s.remotePick.Set(carriedPick(s.carryRef, fromState.Repos, state.Repos))
	}
	s.carryFrom = ""
	s.carryRef = ""
}

func (s *session) applySeedPick() {
	list, ok := s.repoLists.Peek()[s.seedMachine]
	if s.seedMachine == "" || !ok || !list.Loaded || s.machine.Peek() != s.seedMachine {
		return
	}
	if !s.remotePick.Peek().Set {
		s.remotePick.Set(seedRemotePick(s.seedRepo, list.Repos))
	}
	s.seedMachine, s.seedRepo = "", ""
}

func repoListProblem(st remoteRepoList) string {
	if st.Failed != "" {
		return st.Failed
	}
	return st.Reason
}

func (s *session) ensureRemoteEngines(machine string) {
	if machine == "" || s.engProbed[machine] {
		return
	}
	s.engProbed[machine] = true
	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), 15*time.Second)
		defer cancel()
		var reply struct {
			Engines []remoteEngine `json:"engines"`
		}
		if err := s.request(ctx, "machines.engines", map[string]any{"machine": machine}, &reply); err != nil {
			s.dispatch(func() { delete(s.engProbed, machine) })
			return
		}
		s.dispatch(func() {
			next := maps.Clone(s.remoteEngines.Peek())
			if next == nil {
				next = map[string][]remoteEngine{}
			}
			next[machine] = reply.Engines
			s.remoteEngines.Set(next)
		})
	}()
}

func (s *session) remoteProblem(machine string, st remoteRepoList) string {
	failed := func(detail string) string {
		return replace2(i18n.Peek("newsession.remoteFailed"), machine, detail)
	}
	if st.Failed != "" {
		return failed(st.Failed)
	}
	var key, msg string
	switch st.Reason {
	case "":
		return ""
	case "offline":
		key = "newsession.remoteOffline"
	case "outdated":
		key = "newsession.remoteOutdated"
	default:
		msg = st.Message
		if msg == "" {
			msg = st.Reason
		}
		return failed(msg)
	}
	return strings.Replace(i18n.Peek(key), "%s", machine, 1)
}
