package bots

import (
	"regexp"
	"slices"
	"strings"

	s "github.com/egoist/mygo/style"

	"rove-native/internal/avatar"
	"rove-native/internal/state"
)

const listWake = "[wake] "

var (
	listSampled   = []string{"brief", "prs", "review", "research", "rove"}
	listRoleIDs   = []string{"prs", "brief", "research", "review"}
	listFirstLook = avatar.Look{Shape: "circle", Color: "#f08a24"}
	listLooks     = map[string]avatar.Look{
		"prs":      {Shape: "circle", Color: "#2fbfa0"},
		"brief":    {Shape: "squircle", Color: "#f08a24"},
		"research": {Shape: "cloud", Color: "#8b5cf6"},
		"review":   {Shape: "triangle", Color: "#3ecf8e"},
	}
	listRoveHome = regexp.MustCompile(`[\\/]bots[\\/]rove$`)
	listRoveRepo = regexp.MustCompile(`(^|[\\/]bots[\\/])rove$`)
)

type listRole struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Purpose string `json:"purpose"`
}

type listStart struct {
	id   string
	mine *listRole
	look avatar.Look
}

type listDraft struct {
	Name, Purpose  string
	Look           avatar.Look
	Checkins, Asks bool
}

func listBots(p Payload, archived bool) []Task {
	source := p.Tasks
	if archived {
		source = p.Archived
	}
	var out []Task
	for _, t := range source {
		if isBot(t) && (archived || !t.Archived) {
			out = append(out, t)
		}
	}
	return out
}

func listHasRove(tasks []Task) bool {
	return slices.ContainsFunc(tasks, func(t Task) bool { return listRoveHome.MatchString(t.Repo) })
}

func listTaken(p Payload) []string {
	var names []string
	for _, t := range listBots(p, false) {
		names = append(names, t.Name())
	}
	return names
}

func listRoleName(id string) string {
	if id == "rove" {
		return "Rove"
	}
	return listPeek("role_" + id)
}

func listRoleToTry(p Payload) string {
	made := map[string]bool{}
	for _, t := range append(listBots(p, false), listBots(p, true)...) {
		made[strings.ToLower(strings.TrimSpace(t.Name()))] = true
	}
	for _, id := range listSampled {
		if id != "rove" && !made[strings.ToLower(listRoleName(id))] {
			return id
		}
	}
	return ""
}

func listFreeName(base string, taken []string) string {
	name := base
	for n := 2; slices.ContainsFunc(taken, func(t string) bool { return strings.EqualFold(t, name) }); n++ {
		name = base + " " + itoa(n)
	}
	return name
}

func listWorn(m *Model, p Payload) []avatar.Look {
	var worn []avatar.Look
	for _, t := range listBots(p, false) {
		worn = append(worn, m.Look(t.ID))
	}
	return worn
}

func listRoleLooks(count int, worn []avatar.Look) []avatar.Look {
	var looks []avatar.Look
	for range count {
		looks = append(looks, avatar.FreeLook(append(slices.Clone(worn), looks...)))
	}
	return looks
}

func listDefaults(m *Model, start listStart) listDraft {
	p := m.Payload.Peek()
	draft := listDraft{Checkins: true}
	switch {
	case start.mine != nil:
		draft.Name = listFreeName(start.mine.Name, listTaken(p))
		draft.Purpose = start.mine.Purpose
		draft.Look = start.look
	case start.id != "own" && start.id != "rove":
		draft.Name = listFreeName(listRoleName(start.id), listTaken(p))
		draft.Purpose = listPeek("roleFor_" + start.id)
		draft.Look = listLooks[start.id]
	}
	if lookEmpty(draft.Look) {
		draft.Look = avatar.FreeLook(listWorn(m, p))
	}
	return draft
}

func listRequest(start listStart, draft listDraft, checkins bool) map[string]any {
	var args map[string]any
	if start.id == "rove" {
		args = map[string]any{"template": "rove", "hello": listWake + listPeek("wakeRove")}
	} else {
		args = map[string]any{"name": strings.TrimSpace(draft.Name), "look": draft.Look}
		hello := listPeek("wake")
		if prompt := strings.TrimSpace(draft.Purpose); prompt != "" {
			args["prompt"] = prompt
			hello = listPeek("wakeBriefed")
		}
		args["hello"] = listWake + hello
	}
	if !checkins {
		args["checkins"] = false
	}
	return args
}

func listFace(app *state.App, id string, look avatar.Look, size float32) {
	repo := id
	if id == "own" {
		repo = ""
	}
	listAvatar(app, repo, look, size, s.Color{}, false)
}

func listAvatar(app *state.App, repo string, look avatar.Look, size float32, ring s.Color, follow bool) {
	if !ring.IsSet() {
		ring = app.Palette.Get().Surface
	}
	avatar.View(avatar.Props{Repo: repo, Look: look, Size: size, Ring: ring, Follow: follow, Lively: follow, NoNap: true})
}
