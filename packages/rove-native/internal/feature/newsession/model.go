package newsession

import (
	"fmt"
	"maps"
	"regexp"
	"slices"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/i18n"
)

const repoCap = 8

const shellEngine = ":shell"

type modelOption struct {
	ID    string `json:"id"`
	Label string `json:"label"`
}

type rawEnginePath struct {
	D       string    `json:"d"`
	Fill    string    `json:"fill"`
	EvenOdd bool      `json:"evenodd"`
	Plate   bool      `json:"plate"`
	Fade    []float64 `json:"fade"`
}

type rawEngineIcon struct {
	ViewBox string          `json:"viewBox"`
	Image   string          `json:"image"`
	Paths   []rawEnginePath `json:"paths"`
}

type engineRow struct {
	ID           string         `json:"id"`
	Name         string         `json:"name"`
	Protocol     string         `json:"protocol"`
	Enabled      *bool          `json:"enabled"`
	Installed    *bool          `json:"installed"`
	Ready        *bool          `json:"ready"`
	AcceptsModel *bool          `json:"acceptsModel"`
	Models       []modelOption  `json:"models"`
	EffortLevels []string       `json:"effortLevels"`
	Icon         *rawEngineIcon `json:"icon"`
	SVG          *ui.SVG        `json:"-"`
	Img          ui.ImageSource `json:"-"`
}

type rerunCodeOn struct {
	Machine string `json:"machine"`
	InPlace bool   `json:"inPlace"`
}

type rerunMachine struct {
	ID string `json:"id"`
}

type rerunBrief struct {
	Prompt  string        `json:"prompt"`
	Repo    string        `json:"repo"`
	Engine  string        `json:"engine"`
	BaseRef string        `json:"baseRef"`
	CodeOn  *rerunCodeOn  `json:"codeOn"`
	Machine *rerunMachine `json:"machine"`
}

type remoteEngine struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Installed *bool  `json:"installed"`
}

type adoptableWorktree struct {
	Path        string `json:"path"`
	Branch      string `json:"branch"`
	Dirty       *bool  `json:"dirty"`
	RoveManaged bool   `json:"roveManaged"`
}

type probeResult struct {
	OK        bool                `json:"ok"`
	Repo      string              `json:"repo"`
	Reason    string              `json:"reason"`
	Git       *bool               `json:"git"`
	Denied    bool                `json:"denied"`
	Branches  []string            `json:"branches"`
	Current   *string             `json:"current"`
	Worktrees []adoptableWorktree `json:"worktrees"`
}

type machineRow struct {
	Alias     string `json:"alias"`
	HostLabel string `json:"hostLabel"`
	State     string `json:"state"`
	Version   string `json:"version"`
	Behind    bool   `json:"behind"`
	Sandbox   bool   `json:"sandbox"`
}

type remoteRepo struct {
	ID        string   `json:"id"`
	Primary   *string  `json:"primary"`
	Checkouts []string `json:"checkouts"`
}

type remotePickState struct {
	Set   bool
	Ref   string
	Clone bool
}

type remoteRepoList struct {
	Repos   []remoteRepo
	Loaded  bool
	Reason  string
	Message string
	Failed  string
}

type githubRepo struct {
	NameWithOwner string `json:"nameWithOwner"`
	Description   string `json:"description"`
	IsPrivate     bool   `json:"isPrivate"`
}

type githubRepos struct {
	Repos  []githubRepo
	Loaded bool
}

type fsListing struct {
	Base  string   `json:"base"`
	Home  string   `json:"home"`
	Names []string `json:"names"`
	Git   []string `json:"git"`
	Dir   *string  `json:"dir"`
}

type spawnReply struct {
	TaskIDs        []string `json:"taskIds"`
	GroupID        string   `json:"groupId"`
	Machine        string   `json:"machine"`
	PendingStartID string   `json:"pendingStartId"`
}

type openTaskReply struct {
	TaskID         string `json:"taskId"`
	PendingStartID string `json:"pendingStartId"`
}

type enginePins struct {
	Model  string `json:"model,omitempty"`
	Effort string `json:"effort,omitempty"`
}

type engineSet struct {
	Engine string
	Model  string
	Effort string
}

type startRepo struct {
	Repo    string
	BaseRef string
}

type startInput struct {
	Repos       []startRepo
	Branch      string
	Engine      string
	CommandFrom string
	Engines     []string
	Prompt      string
	At          *time.Time
	Pins        enginePins
	PinsOf      map[string]enginePins
	Clones      []string
}

type attachment struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Path string `json:"path"`
	Kind string `json:"kind"`
}

type pendingAttachment struct {
	Key    string
	Name   string
	Thumb  ui.ImageSource
	Failed string
}

func offeredEngines(engines []engineRow, keep string) []engineRow {
	out := make([]engineRow, 0, len(engines))
	for _, e := range engines {
		enabled := e.Enabled == nil || *e.Enabled
		installed := e.Installed == nil || *e.Installed
		if (enabled && installed) || e.ID == keep {
			out = append(out, e)
		}
	}
	return out
}

func engineReady(e engineRow) bool {
	return e.Ready == nil || *e.Ready
}

func defaultEngineID(offered []engineRow, preferred string) string {
	for _, e := range offered {
		if e.ID == preferred {
			return e.ID
		}
	}
	for _, e := range offered {
		if engineReady(e) {
			return e.ID
		}
	}
	if len(offered) > 0 {
		return offered[0].ID
	}
	return ""
}

func toggleEngine(ids []string, id string) []string {
	if !slices.Contains(ids, id) {
		return append(slices.Clone(ids), id)
	}
	if len(ids) <= 1 {
		return slices.Clone(ids)
	}
	out := make([]string, 0, len(ids)-1)
	for _, cur := range ids {
		if cur != id {
			out = append(out, cur)
		}
	}
	return out
}

func engineChipLabel(names []string) string {
	if len(names) == 0 {
		return ""
	}
	if len(names) == 1 {
		return names[0]
	}
	rest := len(names) - 2
	if rest > 0 {
		return fmt.Sprintf("%s + %s +%d", names[0], names[1], rest)
	}
	return names[0] + " + " + names[1]
}

func toggleRepo(repos []string, path string, limit int) []string {
	if slices.Contains(repos, path) {
		return slices.DeleteFunc(slices.Clone(repos), func(p string) bool { return p == path })
	}
	if len(repos) >= limit {
		return slices.Clone(repos)
	}
	return append(slices.Clone(repos), path)
}

func startsInPlace(worktree, plain bool, picked int) bool {
	return (!worktree || plain) && picked == 1
}

var windowsPath = regexp.MustCompile(`^(?:[A-Za-z]:(?:[\\/]|$)|\\\\)`)
var sepRe = regexp.MustCompile(`[\\/]`)

func isWindowsPath(path string) bool {
	return windowsPath.MatchString(path)
}

func lastSeparator(path string) int {
	if isWindowsPath(path) || strings.HasPrefix(path, `~\`) {
		return max(strings.LastIndex(path, "/"), strings.LastIndex(path, `\`))
	}
	return strings.LastIndex(path, "/")
}

func splitRepoRow(path string) (base, dir string) {
	at := lastSeparator(path)
	if at < 0 || at == len(path)-1 {
		return path, ""
	}
	return path[at+1:], path[:at+1]
}

func pathParts(path string) []string {
	var parts []string
	for _, p := range sepRe.Split(path, -1) {
		if p != "" {
			parts = append(parts, p)
		}
	}
	return parts
}

func pathTail(path string, depth int) string {
	parts := pathParts(path)
	if len(parts) == 0 {
		return path
	}
	if depth > len(parts) {
		depth = len(parts)
	}
	return strings.Join(parts[len(parts)-depth:], "/")
}

func repoFolder(repo string) string {
	if tail := pathTail(repo, 1); tail != "" {
		return tail
	}
	return repo
}

func projectLabel(repo string, others []string) string {
	base := repoFolder(repo)
	var same []string
	for _, other := range others {
		if other != repo && repoFolder(other) == base {
			same = append(same, other)
		}
	}
	if len(same) == 0 {
		return base
	}
	deepest := len(pathParts(repo))
	depth := 2
	for depth < deepest {
		tail := pathTail(repo, depth)
		clash := false
		for _, other := range same {
			if pathTail(other, depth) == tail {
				clash = true
				break
			}
		}
		if !clash {
			break
		}
		depth++
	}
	return pathTail(repo, depth)
}

func repoChipLabel(repos, clones, known []string) string {
	if len(repos) > 0 {
		primary := repos[0]
		extra := len(repos) - 1 + len(clones)
		name := projectLabel(primary, append(slices.Clone(known), repos[1:]...))
		if extra > 0 {
			return fmt.Sprintf("%s +%d", name, extra)
		}
		return name
	}
	if len(clones) == 0 {
		return ""
	}
	name := cloneLabel(clones[0])
	if len(clones) > 1 {
		return fmt.Sprintf("%s +%d", name, len(clones)-1)
	}
	return name
}

func cloneLabel(ref string) string {
	ref = strings.TrimSuffix(ref, ".git")
	parts := strings.FieldsFunc(ref, func(r rune) bool { return r == '/' || r == ':' })
	if len(parts) > 2 {
		parts = parts[len(parts)-2:]
	}
	return strings.Join(parts, "/")
}

func isAbsolutePath(path string) bool {
	return strings.HasPrefix(path, "/") || isWindowsPath(path)
}

func isPathInput(value string) bool {
	return strings.HasPrefix(value, "~") || strings.Contains(value, "/") || isWindowsPath(value)
}

func expandTilde(value, home string) string {
	if home == "" {
		return value
	}
	if value == "~" {
		return home
	}
	if strings.HasPrefix(value, "~/") || strings.HasPrefix(value, `~\`) {
		return home + value[1:]
	}
	return value
}

func stripTrailingSlash(path string) string {
	root := 1
	if isWindowsPath(path) && len(path) >= 3 && path[1] == ':' {
		root = 3
	}
	end := len(path)
	for end > root && (path[end-1] == '/' || (isWindowsPath(path) && path[end-1] == '\\')) {
		end--
	}
	return path[:end]
}

func repoMatches(path, query string) bool {
	q := strings.ToLower(strings.TrimSpace(query))
	if strings.ContainsAny(q, `/\`) {
		return strings.Contains(strings.ToLower(path), q)
	}
	return strings.Contains(strings.ToLower(repoFolder(path)), q)
}

func repoMatchRank(path, query string) int {
	q := strings.ToLower(strings.TrimSpace(query))
	base := strings.ToLower(repoFolder(path))
	if base == q {
		return 0
	}
	if strings.Contains(base, q) {
		return 1
	}
	return 2
}

var gitURL = regexp.MustCompile(`(?i)^(?:https?|ssh|git)://[A-Za-z0-9\[\]\S*]+$|^[A-Za-z0-9._-]+@[A-Za-z0-9][A-Za-z0-9.-]*:\S+$`)
var githubShorthand = regexp.MustCompile(`(?i)^([A-Za-z0-9][A-Za-z0-9-]{0,38})/([A-Za-z0-9._-]{1,100})$`)

func shorthandName(v string) (string, bool) {
	m := githubShorthand.FindStringSubmatch(strings.TrimSpace(v))
	if m == nil {
		return "", false
	}
	repo := m[2]
	trimmed := strings.TrimSuffix(strings.TrimSuffix(repo, ".git"), ".")
	if strings.Trim(trimmed, ".") == "" {
		return "", false
	}
	return m[1] + "/" + strings.TrimSuffix(repo, ".git"), true
}

var githubHost = regexp.MustCompile(`(?i)^(?:https?://(?:www\.)?github\.com/|(?:ssh://)?git@github\.com[:/])`)

func cloneSource(query string) string {
	v := strings.TrimSpace(query)
	if gitURL.MatchString(v) || func() bool { _, ok := shorthandName(v); return ok }() {
		return v
	}
	return ""
}

func githubRepoName(query string) string {
	v := strings.TrimSpace(query)
	stripped := githubHost.ReplaceAllString(v, "")
	if stripped == v {
		if name, ok := shorthandName(v); ok {
			return strings.ToLower(name)
		}
		return ""
	}
	cleaned := strings.FieldsFunc(stripped, func(r rune) bool { return r == '/' || r == '?' || r == '#' })
	if len(cleaned) < 2 {
		return ""
	}
	return strings.ToLower(cleaned[0] + "/" + strings.TrimSuffix(cleaned[1], ".git"))
}

func githubRepoHeld(held []string, nameWithOwner string) bool {
	name := strings.ToLower(nameWithOwner)
	base := name
	if i := strings.LastIndex(name, "/"); i >= 0 {
		base = name[i+1:]
	}
	for _, path := range held {
		if strings.ToLower(repoFolder(path)) == base || strings.ToLower(path) == "github.com/"+name || strings.ToLower(path) == name {
			return true
		}
	}
	return false
}

func matchBranch(name, query string) string {
	q := strings.ToLower(strings.TrimSpace(query))
	lower := strings.ToLower(name)
	if strings.Contains(lower, q) {
		return "substring"
	}
	if !strings.Contains(q, "/") {
		return ""
	}
	parts := strings.Split(q, "/")
	next := 0
	for _, segment := range strings.Split(lower, "/") {
		if next < len(parts) && strings.HasPrefix(segment, parts[next]) {
			next++
		}
	}
	if next == len(parts) {
		return "segments"
	}
	return ""
}

func filterBranches(all []string, query string) []string {
	if strings.TrimSpace(query) == "" {
		return all
	}
	var substring, segments []string
	for _, name := range all {
		switch matchBranch(name, query) {
		case "substring":
			substring = append(substring, name)
		case "segments":
			segments = append(segments, name)
		}
	}
	return append(substring, segments...)
}

func remoteRef(repo remoteRepo) string {
	if !strings.HasPrefix(repo.ID, "root:") {
		return repo.ID
	}
	if repo.Primary != nil && *repo.Primary != "" {
		return *repo.Primary
	}
	if len(repo.Checkouts) > 0 {
		return repo.Checkouts[0]
	}
	return repo.ID
}

func remoteCheckout(pick remotePickState, repos []remoteRepo) string {
	if !pick.Set || pick.Clone {
		return ""
	}
	if isAbsolutePath(pick.Ref) {
		return pick.Ref
	}
	for _, repo := range repos {
		if repo.ID == pick.Ref {
			if repo.Primary != nil && *repo.Primary != "" {
				return *repo.Primary
			}
			if len(repo.Checkouts) > 0 {
				return repo.Checkouts[0]
			}
		}
	}
	return ""
}

func seedRemotePick(seed string, repos []remoteRepo) remotePickState {
	if seed == "" {
		if len(repos) == 1 {
			return remotePickState{Set: true, Ref: remoteRef(repos[0])}
		}
		return remotePickState{}
	}
	for _, repo := range repos {
		if repo.ID == seed || slices.Contains(repo.Checkouts, seed) {
			return remotePickState{Set: true, Ref: remoteRef(repo)}
		}
	}
	if isAbsolutePath(seed) {
		return remotePickState{Set: true, Ref: seed}
	}
	return remotePickState{}
}

func carriedPick(ref string, from, to []remoteRepo) remotePickState {
	id := ref
	for _, repo := range from {
		if repo.ID == ref || slices.Contains(repo.Checkouts, ref) {
			id = repo.ID
			break
		}
	}
	for _, repo := range to {
		if repo.ID == id {
			return remotePickState{Set: true, Ref: remoteRef(repo)}
		}
	}
	if strings.HasPrefix(id, "root:") || isAbsolutePath(id) {
		return remotePickState{}
	}
	if id == "" {
		return remotePickState{}
	}
	return remotePickState{Set: true, Ref: id, Clone: true}
}

func enginesThere(here []engineRow, there []remoteEngine) ([]engineRow, map[string]bool) {
	usable := map[string]bool{}
	for _, e := range there {
		if e.Installed == nil || *e.Installed {
			usable[e.ID] = true
		}
	}
	missing := map[string]bool{}
	if len(there) > 0 {
		for _, e := range here {
			if !usable[e.ID] {
				missing[e.ID] = true
			}
		}
	}
	known := map[string]bool{}
	for _, e := range here {
		known[e.ID] = true
	}
	rows := slices.Clone(here)
	for _, e := range there {
		if usable[e.ID] && !known[e.ID] {
			name := e.Name
			if name == "" {
				name = e.ID
			}
			rows = append(rows, engineRow{ID: e.ID, Name: name})
		}
	}
	return rows, missing
}

func fitSet(engine *engineRow, want engineSet) engineSet {
	out := engineSet{
		Engine: want.Engine,
		Model:  strings.TrimSpace(want.Model),
		Effort: strings.TrimSpace(want.Effort),
	}
	if engine != nil {
		out.Engine = engine.ID
		if engine.AcceptsModel != nil && !*engine.AcceptsModel {
			out.Model = ""
		}
		if !slices.Contains(engine.EffortLevels, out.Effort) {
			out.Effort = ""
		}
	}
	return out
}

func setPins(set engineSet) enginePins {
	return enginePins{Model: strings.TrimSpace(set.Model), Effort: strings.TrimSpace(set.Effort)}
}

var claudeModelRe = regexp.MustCompile(`^(fable|opus|sonnet|haiku)(?:-(\d+)(?:-(\d+))?)?(?:-\d{8})?(\[[^\]]+\])?$`)

func formatModelLabel(engineID, id string, models []modelOption) string {
	raw := strings.TrimSpace(id)
	if raw == "" {
		return ""
	}
	for _, m := range models {
		if m.ID == raw && m.Label != "" {
			return m.Label
		}
	}
	norm := strings.ToLower(raw)
	if engineID == "" || engineID == "claude" {
		norm = strings.TrimPrefix(norm, "claude-")
		if match := claudeModelRe.FindStringSubmatch(norm); match != nil {
			family := strings.ToUpper(match[1][:1]) + match[1][1:]
			version := match[2]
			if match[3] != "" {
				version += "." + match[3]
			}
			out := family
			if version != "" {
				out += " " + version
			}
			if match[4] != "" {
				out += " " + match[4]
			}
			return out
		}
	}
	return raw
}

func modelLabel(engine *engineRow, model string) string {
	if engine == nil {
		return formatModelLabel("", model, nil)
	}
	return formatModelLabel(engine.ID, model, engine.Models)
}

func setLabel(engine *engineRow, set engineSet, fallback string) string {
	name := fallback
	if engine != nil && engine.Name != "" {
		name = engine.Name
	}
	parts := []string{name}
	if set.Model != "" {
		parts = append(parts, modelLabel(engine, set.Model))
	}
	if set.Effort != "" {
		parts = append(parts, set.Effort)
	}
	return strings.Join(parts, " · ")
}

func modelNameNames(engines []engineRow, ids []string) []string {
	out := make([]string, 0, len(ids))
	for _, id := range ids {
		name := id
		for _, e := range engines {
			if e.ID == id {
				name = e.Name
				if name == "" {
					name = id
				}
				break
			}
		}
		out = append(out, name)
	}
	return out
}

func spawnArgs(input startInput) map[string]any {
	args := map[string]any{}
	var primary startRepo
	var extras []startRepo
	if len(input.Repos) > 0 {
		primary = input.Repos[0]
		extras = input.Repos[1:]
	}
	if primary.Repo == "" && len(input.Clones) == 0 {
		return nil
	}
	title := ""
	if input.At != nil {
		title = deriveTitleFromPrompt(input.Prompt)
	}
	compare := len(input.Engines) > 1
	if primary.Repo != "" {
		args["repo"] = primary.Repo
		if primary.BaseRef != "" {
			args["baseBranch"] = primary.BaseRef
		}
	}
	if len(extras) > 0 {
		rows := make([]map[string]any, 0, len(extras))
		for _, e := range extras {
			row := map[string]any{"repo": e.Repo}
			if e.BaseRef != "" {
				row["baseRef"] = e.BaseRef
			}
			rows = append(rows, row)
		}
		args["extraRepos"] = rows
	}
	if len(input.Clones) > 0 {
		args["clones"] = slices.Clone(input.Clones)
	}
	if !compare && len(input.Repos)+len(input.Clones) > 1 && input.Branch != "" {
		args["branch"] = input.Branch
	}
	if input.At != nil {
		args["scheduleAt"] = input.At.UTC().Format("2006-01-02T15:04:05.000Z")
		args["schedulePrompt"] = input.Prompt
	} else if input.Prompt != "" {
		args["prompt"] = input.Prompt
	}
	if title != "" {
		args["title"] = title
	}
	if compare {
		agents := make([]string, 0, len(input.Engines))
		for _, id := range input.Engines {
			agents = append(agents, id+":1")
		}
		args["agents"] = strings.Join(agents, ",")
		if m := agentPins("model", input.Engines, input.PinsOf); len(m) > 0 {
			args["agentModels"] = m
		}
		if m := agentPins("effort", input.Engines, input.PinsOf); len(m) > 0 {
			args["agentEfforts"] = m
		}
	} else {
		if input.Engine != "" {
			args["engine"] = input.Engine
			if input.CommandFrom != "" {
				args["commandFrom"] = input.CommandFrom
			}
		}
		if input.Pins.Model != "" {
			args["model"] = input.Pins.Model
		}
		if input.Pins.Effort != "" {
			args["effort"] = input.Pins.Effort
		}
	}
	return args
}

func agentPins(field string, ids []string, pinsOf map[string]enginePins) map[string]string {
	out := map[string]string{}
	for _, id := range ids {
		pins := pinsOf[id]
		value := pins.Model
		if field == "effort" {
			value = pins.Effort
		}
		value = strings.TrimSpace(value)
		if value != "" {
			out[id] = value
		}
	}
	return out
}

func remoteSpawnArgs(pick remotePickState, machine, engine, prompt, baseRef, checkout string, engineThere bool, pins enginePins) map[string]any {
	args := map[string]any{"repo": pick.Ref, "machine": machine}
	if checkout != "" {
		args["repo"] = checkout
		args["noWorktree"] = true
	}
	if pick.Clone {
		args["clone"] = true
	}
	if baseRef != "" && checkout == "" {
		args["baseBranch"] = baseRef
	}
	if prompt != "" {
		args["prompt"] = prompt
	}
	if engine != "" {
		args["engine"] = engine
	}
	if engineThere {
		args["engineThere"] = true
	}
	if pins.Model != "" {
		args["model"] = pins.Model
	}
	if pins.Effort != "" {
		args["effort"] = pins.Effort
	}
	if pick.Clone && !engineThere && prompt != "" {
		args["background"] = true
	}
	return args
}

var attachmentLine = regexp.MustCompile(`^(?:images|pdf|files)\[\d+\]: (?:\/.+)$`)

func deriveTitleFromPrompt(prompt string) string {
	lines := strings.Split(prompt, "\n")
	var kept []string
	var names []string
	for _, line := range lines {
		trimmed := strings.TrimSpace(line)
		if attachmentLine.MatchString(trimmed) {
			path := strings.TrimSpace(trimmed[strings.Index(trimmed, ":")+1:])
			if base, _ := splitRepoRow(path); base != "" {
				names = append(names, base)
			}
			continue
		}
		kept = append(kept, line)
	}
	collapsed := strings.Join(strings.Fields(strings.Join(kept, " ")), " ")
	if collapsed == "" {
		collapsed = strings.Join(names, ", ")
	}
	if collapsed == "" {
		return ""
	}
	if utf8.RuneCountInString(collapsed) <= 40 {
		return collapsed
	}
	r := []rune(collapsed)
	return string(r[:40]) + "…"
}

func withRefs(prompt string, attachments []attachment) string {
	if len(attachments) == 0 {
		return prompt
	}
	labels := map[string]string{"image": "images", "pdf": "pdf"}
	refs := make([]string, 0, len(attachments))
	for _, a := range attachments {
		if a.Path == "" {
			continue
		}
		label := labels[a.Kind]
		if label == "" {
			label = "files"
		}
		refs = append(refs, fmt.Sprintf("%s[%d]: %s", label, len(refs), a.Path))
	}
	if len(refs) == 0 {
		return prompt
	}
	if strings.TrimSpace(prompt) == "" {
		return strings.Join(refs, "\n")
	}
	return prompt + "\n\n" + strings.Join(refs, "\n")
}

var afterRe = regexp.MustCompile(`(?i)^\+\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?$`)
var clockRe = regexp.MustCompile(`(?i)^(?:(today|tomorrow|今天|明天)\s*)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$`)

func parseStartAt(text string, now time.Time) *time.Time {
	input := strings.TrimSpace(text)
	if m := afterRe.FindStringSubmatch(input); m != nil && (m[1] != "" || m[2] != "") {
		hours, mins := 0, 0
		if m[1] != "" {
			fmt.Sscanf(m[1], "%d", &hours)
		}
		if m[2] != "" {
			fmt.Sscanf(m[2], "%d", &mins)
		}
		minutes := hours*60 + mins
		if minutes <= 0 {
			return nil
		}
		at := now.Add(time.Duration(minutes) * time.Minute)
		return &at
	}
	m := clockRe.FindStringSubmatch(input)
	if m == nil {
		return nil
	}
	day := strings.ToLower(m[1])
	hour := 0
	fmt.Sscanf(m[2], "%d", &hour)
	minute := 0
	if m[3] != "" {
		fmt.Sscanf(m[3], "%d", &minute)
	}
	meridiem := strings.ToLower(m[4])
	if meridiem != "" {
		if hour < 1 || hour > 12 {
			return nil
		}
		hour = hour%12 + 12*map[bool]int{true: 1}[meridiem == "pm"]
	}
	if hour > 23 || minute > 59 {
		return nil
	}
	loc := now.Location()
	at := time.Date(now.Year(), now.Month(), now.Day(), hour, minute, 0, 0, loc)
	tomorrow := day == "tomorrow" || day == "明天"
	if tomorrow {
		at = at.AddDate(0, 0, 1)
	} else if !at.After(now) {
		if day != "" {
			return nil
		}
		at = at.AddDate(0, 0, 1)
	}
	if !at.After(now) {
		return nil
	}
	return &at
}

func formatStartsAt(at, now time.Time) string {
	same := at.Year() == now.Year() && at.Month() == now.Month() && at.Day() == now.Day()
	if same {
		return fmt.Sprintf("%02d:%02d", at.Hour(), at.Minute())
	}
	weekdaysZh := []string{"周日", "周一", "周二", "周三", "周四", "周五", "周六"}
	weekdaysEn := []string{"Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"}
	day := weekdaysEn[int(at.Weekday())]
	if i18n.LocalePeek() == "zh" {
		day = weekdaysZh[int(at.Weekday())]
	}
	return fmt.Sprintf("%s %02d:%02d", day, at.Hour(), at.Minute())
}

func equalStrings(a, b []string) bool {
	return slices.Equal(a, b)
}

func equalModels(a, b []modelOption) bool {
	return slices.Equal(a, b)
}

func equalEngines(a, b []engineRow) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		x, y := a[i], b[i]
		if x.ID != y.ID || x.Name != y.Name || x.Protocol != y.Protocol || x.SVG != y.SVG ||
			!boolPtrEqual(x.Enabled, y.Enabled) || !boolPtrEqual(x.Installed, y.Installed) ||
			!boolPtrEqual(x.Ready, y.Ready) || !boolPtrEqual(x.AcceptsModel, y.AcceptsModel) ||
			!equalModels(x.Models, y.Models) || !slices.Equal(x.EffortLevels, y.EffortLevels) {
			return false
		}
	}
	return true
}

func equalMachines(a, b []machineRow) bool {
	return slices.Equal(a, b)
}

func equalProbes(a, b map[string]probeResult) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || x.OK != y.OK || x.Repo != y.Repo || x.Reason != y.Reason ||
			!boolPtrEqual(x.Git, y.Git) || x.Denied != y.Denied ||
			!slices.Equal(x.Branches, y.Branches) || !strPtrEqual(x.Current, y.Current) {
			return false
		}
	}
	return true
}

func equalRepoLists(a, b map[string]remoteRepoList) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || x.Loaded != y.Loaded || x.Reason != y.Reason || x.Message != y.Message || x.Failed != y.Failed {
			return false
		}
		if len(x.Repos) != len(y.Repos) {
			return false
		}
		for i := range x.Repos {
			r1, r2 := x.Repos[i], y.Repos[i]
			if r1.ID != r2.ID || !strPtrEqual(r1.Primary, r2.Primary) || !slices.Equal(r1.Checkouts, r2.Checkouts) {
				return false
			}
		}
	}
	return true
}

func equalRemoteEngines(a, b map[string][]remoteEngine) bool {
	if len(a) != len(b) {
		return false
	}
	for k, x := range a {
		y, ok := b[k]
		if !ok || len(x) != len(y) {
			return false
		}
		for i := range x {
			if x[i].ID != y[i].ID || x[i].Name != y[i].Name || !boolPtrEqual(x[i].Installed, y[i].Installed) {
				return false
			}
		}
	}
	return true
}

func equalAttachments(a, b []attachment) bool {
	return slices.Equal(a, b)
}

func equalBases(a, b map[string]string) bool {
	return maps.Equal(a, b)
}

func equalSets(a, b map[string]enginePins) bool {
	return maps.Equal(a, b)
}

func equalPending(a, b []pendingAttachment) bool {
	if len(a) != len(b) {
		return false
	}
	for i := range a {
		if a[i].Key != b[i].Key || a[i].Name != b[i].Name || a[i].Thumb != b[i].Thumb || a[i].Failed != b[i].Failed {
			return false
		}
	}
	return true
}

func boolPtrEqual(a, b *bool) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func strPtrEqual(a, b *string) bool {
	if a == nil || b == nil {
		return a == b
	}
	return *a == *b
}

func derefStr(s *string) string {
	if s == nil {
		return ""
	}
	return *s
}

func plainGit(p probeResult) bool {
	return p.OK && p.Git != nil && !*p.Git
}
