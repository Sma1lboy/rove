package newsession

import (
	"maps"
	"strings"
)

type plan struct {
	prompt            string
	planKey           string
	attachments       []attachment
	repos             []string
	toClones          []string
	bases             map[string]string
	ungrouped         bool
	branchName        string
	worktree          bool
	engineID          string
	engineName        string
	pickIDs           []string
	sets              map[string]engineSet
	pins              enginePins
	pinsOf            map[string]enginePins
	shellOn           bool
	machine           string
	machineName       string
	auto              bool
	sandbox           bool
	engineThere       bool
	remotePick        remotePickState
	remoteBase        string
	remoteHasCheckout bool
	remotePlain       bool
	remoteCheckout    string
	remoteRepos       []remoteRepo
	remoteListLoaded  bool
	remoteProblem     string
	remoteMissing     map[string]bool
	localEngines      []engineRow
	probes            map[string]probeResult
	sandboxRepo       string
	pendingStartID    string
	pendingStartKey   string
	forkOf            string
	runAgain          string
	count             int
	rerun             rerunBrief
}

func planKeyOf(machine, engine, prompt string, atts []attachment, repos, clones []string, branch string, ungrouped, shellOn, engineThere, sandbox bool) string {
	paths := make([]string, 0, len(atts))
	for _, a := range atts {
		paths = append(paths, a.Path)
	}
	parts := []string{
		machine, engine, prompt, strings.Join(paths, ","),
		strings.Join(repos, ","), strings.Join(clones, ","), branch,
	}
	if ungrouped {
		parts = append(parts, "u")
	}
	if shellOn {
		parts = append(parts, "sh")
	}
	if engineThere {
		parts = append(parts, "there")
	}
	if sandbox {
		parts = append(parts, "sb")
	}
	return strings.Join(parts, "\x00")
}

func (s *session) snapshotPlan() plan {
	rows, missing, engineID, _ := s.shownEnginesState()
	local := offeredEngines(s.engines.Get(), "")
	repos := slicesClone(s.repoPicked.Get())
	toClones := slicesClone(s.toClones.Get())
	bases := maps.Clone(s.bases.Get())
	if bases == nil {
		bases = map[string]string{}
	}
	probes := maps.Clone(s.probes.Get())
	if probes == nil {
		probes = map[string]probeResult{}
	}
	machine := s.machine.Get()
	sandbox := s.sandbox.Get()
	engineThere := s.engineThere.Get()
	remotePick := s.remotePick.Get()
	remoteBase := s.remoteBase.Get()
	lists := s.repoLists.Get()
	list := lists[machine]
	remoteProblem := ""
	if machine != "" && list.Loaded {
		remoteProblem = s.remoteProblem(machine, list)
	}
	remotePath := ""
	if machine != "" {
		remotePath = remoteCheckout(remotePick, list.Repos)
	}
	remotePlain := false
	if machine != "" && remotePath != "" {
		if probe, ok := probes[machine+"\x00"+remotePath]; ok && probe.Git != nil && !*probe.Git {
			remotePlain = true
		}
	}
	plain := false
	for _, path := range repos {
		if probe, ok := probes[path]; ok && plainGit(probe) {
			plain = true
		}
	}
	worktree := s.worktree.Get()
	hasCheckout := remotePath != "" && !engineThere && !worktree && !remotePlain
	checkout := ""
	if hasCheckout {
		checkout = remotePath
	}
	ungrouped := s.ungrouped.Get()
	shellOn := s.shellOn.Get() && machine == ""
	pickedCount := len(repos) + len(toClones)
	inPlace := machine == "" && startsInPlace(worktree, plain, pickedCount)
	compareAvailable := machine == "" && !ungrouped && !inPlace && !shellOn
	pickIDs := []string{}
	if s.compareOn.Get() && compareAvailable {
		pickIDs = slicesClone(s.compareIDs.Get())
		if len(pickIDs) == 0 && engineID != "" {
			pickIDs = []string{engineID}
		}
		if len(pickIDs) > 0 {
			engineID = pickIDs[0]
		}
	} else if engineID != "" {
		pickIDs = []string{engineID}
	}
	engineName := engineID
	if e := findEngine(rows, engineID); e != nil {
		engineName = e.Name
	} else if e := findEngine(local, engineID); e != nil {
		engineName = e.Name
	}
	sets := map[string]engineSet{}
	ids := append(slicesClone(pickIDs), engineID)
	for _, id := range ids {
		if id == "" {
			continue
		}
		if _, ok := sets[id]; !ok {
			sets[id] = s.engineSetOf(id)
		}
	}
	pinsOf := map[string]enginePins{}
	for _, id := range pickIDs {
		pinsOf[id] = setPins(sets[id])
	}
	sandboxRepo := ""
	if len(repos) > 0 {
		sandboxRepo = repos[0]
	} else if len(toClones) > 0 {
		sandboxRepo = toClones[0]
	}
	p := plan{
		forkOf:            s.forkOf.Peek(),
		runAgain:          s.runAgain.Peek(),
		count:             s.runCount.Peek(),
		rerun:             s.rerun.Peek(),
		prompt:            s.prompt.Peek(),
		attachments:       slicesClone(s.attachments.Peek()),
		repos:             repos,
		toClones:          toClones,
		bases:             bases,
		ungrouped:         ungrouped,
		branchName:        strings.TrimSpace(s.branchName.Peek()),
		worktree:          worktree,
		engineID:          engineID,
		engineName:        engineName,
		pickIDs:           pickIDs,
		sets:              sets,
		pins:              setPins(sets[engineID]),
		pinsOf:            pinsOf,
		shellOn:           shellOn,
		machine:           machine,
		machineName:       s.remoteMachineName(machine),
		auto:              s.autoMachine.Get(),
		sandbox:           sandbox,
		engineThere:       engineThere,
		remotePick:        remotePick,
		remoteBase:        remoteBase,
		remoteHasCheckout: hasCheckout,
		remotePlain:       remotePlain,
		remoteCheckout:    checkout,
		remoteRepos:       list.Repos,
		remoteListLoaded:  list.Loaded,
		remoteProblem:     remoteProblem,
		remoteMissing:     missing,
		localEngines:      local,
		probes:            probes,
		sandboxRepo:       sandboxRepo,
	}
	p.planKey = planKeyOf(machine, engineID, p.prompt, p.attachments, repos, toClones, p.branchName, ungrouped, shellOn, engineThere, sandbox)
	if p.forkOf != "" || p.runAgain != "" {
		p.planKey += "\x00" + p.forkOf + "\x00" + p.runAgain + "\x00" + itoa(p.count)
	}
	if s.pendingStartID != "" && s.pendingStartKey == p.planKey {
		p.pendingStartID = s.pendingStartID
		p.pendingStartKey = s.pendingStartKey
	} else if s.pendingStartID != "" && s.pendingStartKey != p.planKey {
		s.pendingStartID = ""
		s.pendingStartKey = ""
	}
	return p
}
