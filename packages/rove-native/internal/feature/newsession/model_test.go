package newsession

import (
	"slices"
	"testing"
	"time"

	"rove-native/internal/i18n"
)

func TestOfferedEnginesAndDefault(t *testing.T) {
	f := false
	tr := true
	engines := []engineRow{
		{ID: "a", Name: "A", Installed: &f},
		{ID: "b", Name: "B", Ready: &f},
		{ID: "c", Name: "C", Enabled: &tr, Ready: &tr},
	}
	offered := offeredEngines(engines, "")
	if len(offered) != 2 || offered[0].ID != "b" || offered[1].ID != "c" {
		t.Fatalf("offered = %+v", offered)
	}
	if got := offeredEngines(engines, "a"); len(got) != 3 {
		t.Fatalf("keep offered = %+v", got)
	}
	if got := defaultEngineID(offered, "b"); got != "b" {
		t.Fatalf("default preferred = %q", got)
	}
	if got := defaultEngineID(offered, "missing"); got != "c" {
		t.Fatalf("default ready = %q", got)
	}
	if got := defaultEngineID([]engineRow{{ID: "x", Ready: &f}}, ""); got != "x" {
		t.Fatalf("default fallback = %q", got)
	}
}

func TestEngineTogglesAndChipLabel(t *testing.T) {
	ids := []string{"a"}
	ids = toggleEngine(ids, "a")
	if !slices.Equal(ids, []string{"a"}) {
		t.Fatalf("single toggle = %v", ids)
	}
	ids = toggleEngine(ids, "b")
	if !slices.Equal(ids, []string{"a", "b"}) {
		t.Fatalf("add = %v", ids)
	}
	ids = toggleEngine(ids, "a")
	if !slices.Equal(ids, []string{"b"}) {
		t.Fatalf("remove = %v", ids)
	}
	if got := engineChipLabel([]string{"Claude"}); got != "Claude" {
		t.Fatalf("one = %q", got)
	}
	if got := engineChipLabel([]string{"Claude", "Codex"}); got != "Claude + Codex" {
		t.Fatalf("two = %q", got)
	}
	if got := engineChipLabel([]string{"Claude", "Codex", "Grok"}); got != "Claude + Codex +1" {
		t.Fatalf("three = %q", got)
	}
}

func TestReposAndLabels(t *testing.T) {
	repos := []string{}
	for _, p := range []string{"/w/a", "/w/b", "/w/c"} {
		repos = toggleRepo(repos, p, 2)
	}
	if !slices.Equal(repos, []string{"/w/a", "/w/b"}) {
		t.Fatalf("cap = %v", repos)
	}
	repos = toggleRepo(repos, "/w/a", 2)
	if !slices.Equal(repos, []string{"/w/b"}) {
		t.Fatalf("toggle off = %v", repos)
	}
	if !startsInPlace(false, false, 1) || startsInPlace(true, false, 1) || startsInPlace(false, false, 2) || !startsInPlace(true, true, 1) {
		t.Fatal("startsInPlace")
	}
	if got := repoChipLabel([]string{"/a/app"}, nil, nil); got != "app" {
		t.Fatalf("single = %q", got)
	}
	if got := repoChipLabel([]string{"/one/app", "/two/app"}, nil, nil); got != "one/app +1" {
		t.Fatalf("dupe = %q", got)
	}
	if got := repoChipLabel(nil, []string{"owner/repo"}, nil); got != "owner/repo" {
		t.Fatalf("clone = %q", got)
	}
	if got := repoChipLabel([]string{"/a/app"}, []string{"owner/x"}, []string{"owner/x"}); got != "app +1" {
		t.Fatalf("extra = %q", got)
	}
	if got := cloneLabel("https://github.com/owner/repo.git"); got != "owner/repo" {
		t.Fatalf("cloneLabel = %q", got)
	}
}

func TestBranchAndRepoMatching(t *testing.T) {
	all := []string{"main", "feature/login", "feature/logout", "fix/login"}
	got := filterBranches(all, "login")
	if len(got) != 2 {
		t.Fatalf("filter substring = %v", got)
	}
	got = filterBranches(all, "feat/log")
	if len(got) != 2 || got[0] != "feature/login" {
		t.Fatalf("filter segments = %v", got)
	}
	if !repoMatches("/x/rove-web", "web") || repoMatches("/x/rove-web", "tui") {
		t.Fatal("repoMatches")
	}
	if repoMatchRank("/x/rove", "rove") != 0 || repoMatchRank("/x/rove-web", "rove") != 1 {
		t.Fatal("repoMatchRank")
	}
	if cloneSource("owner/repo") != "owner/repo" || cloneSource("https://example.com/a/b.git") == "" || cloneSource("not a repo") != "" {
		t.Fatal("cloneSource")
	}
	if githubRepoName("https://github.com/Owner/Repo.git") != "owner/repo" || githubRepoName("owner/repo") != "owner/repo" || githubRepoName("hello") != "" {
		t.Fatal("githubRepoName")
	}
	if !githubRepoHeld([]string{"/x/repo"}, "owner/repo") || githubRepoHeld([]string{"/x/other"}, "owner/repo") {
		t.Fatal("githubRepoHeld")
	}
}

func TestSpawnArgs(t *testing.T) {
	at := time.Date(2026, 12, 26, 22, 30, 0, 0, time.UTC)
	args := spawnArgs(startInput{
		Repos:  []startRepo{{Repo: "/a", BaseRef: "main"}, {Repo: "/b"}},
		Branch: "work", Engine: "claude",
		Prompt: "fix the bug", At: &at,
		Pins: enginePins{Model: "opus", Effort: "high"},
	})
	if args["repo"] != "/a" || args["baseBranch"] != "main" {
		t.Fatalf("primary = %#v", args)
	}
	extras, ok := args["extraRepos"].([]map[string]any)
	if !ok || len(extras) != 1 || extras[0]["repo"] != "/b" {
		t.Fatalf("extras = %#v", args["extraRepos"])
	}
	if args["branch"] != "work" {
		t.Fatalf("branch = %v", args["branch"])
	}
	if args["scheduleAt"] != "2026-12-26T22:30:00.000Z" || args["schedulePrompt"] != "fix the bug" {
		t.Fatalf("schedule = %v / %v", args["scheduleAt"], args["schedulePrompt"])
	}
	if args["title"] != "fix the bug" || args["engine"] != "claude" || args["model"] != "opus" || args["effort"] != "high" {
		t.Fatalf("fields = %#v", args)
	}
	if _, ok := args["prompt"]; ok {
		t.Fatal("scheduled prompt must not be sent")
	}
	compare := spawnArgs(startInput{
		Repos: []startRepo{{Repo: "/a"}}, Branch: "ignored",
		Engines: []string{"claude", "codex"}, Prompt: "go",
		PinsOf: map[string]enginePins{"claude": {Model: "opus"}, "codex": {Effort: "high"}},
	})
	if compare["agents"] != "claude:1,codex:1" || compare["branch"] != nil || compare["engine"] != nil {
		t.Fatalf("compare = %#v", compare)
	}
	models := compare["agentModels"].(map[string]string)
	efforts := compare["agentEfforts"].(map[string]string)
	if models["claude"] != "opus" || efforts["codex"] != "high" {
		t.Fatalf("pins = %#v %#v", models, efforts)
	}
	single := spawnArgs(startInput{Repos: []startRepo{{Repo: "/a"}}, Branch: "drop", Engine: "claude", Prompt: "go"})
	if single["branch"] != nil || single["engine"] != "claude" {
		t.Fatalf("single = %#v", single)
	}
	if spawnArgs(startInput{Prompt: "no repo"}) != nil {
		t.Fatal("expected nil args without repo")
	}
}

func TestRemoteSpawnArgs(t *testing.T) {
	args := remoteSpawnArgs(remotePickState{Set: true, Ref: "owner/repo", Clone: true}, "dev", "claude", "hello", "main", "", true, enginePins{Model: "opus", Effort: "high"})
	if args["repo"] != "owner/repo" || args["machine"] != "dev" || args["clone"] != true {
		t.Fatalf("remote = %#v", args)
	}
	if args["baseBranch"] != "main" || args["engine"] != "claude" || args["engineThere"] != true {
		t.Fatalf("remote fields = %#v", args)
	}
	if _, ok := args["background"]; ok {
		t.Fatal("agent there must not run background")
	}
	inPlace := remoteSpawnArgs(remotePickState{Set: true, Ref: "owner/repo"}, "dev", "claude", "hello", "ignored", "/remote/repo", false, enginePins{})
	if inPlace["repo"] != "/remote/repo" || inPlace["noWorktree"] != true || inPlace["baseBranch"] != nil {
		t.Fatalf("in place = %#v", inPlace)
	}
	cloneHere := remoteSpawnArgs(remotePickState{Set: true, Ref: "owner/repo", Clone: true}, "dev", "claude", "hello", "", "", false, enginePins{})
	if cloneHere["background"] != true {
		t.Fatalf("clone here = %#v", cloneHere)
	}
}

func TestParseStartAt(t *testing.T) {
	loc := time.FixedZone("test", 3600)
	now := time.Date(2026, 12, 26, 20, 0, 0, 0, loc)
	cases := []struct {
		text string
		want string
	}{
		{"22:30", "2026-12-26T22:30:00+01:00"},
		{"9:15", "2026-12-27T09:15:00+01:00"},
		{"tomorrow 9:00", "2026-12-27T09:00:00+01:00"},
		{"明天 8:00", "2026-12-27T08:00:00+01:00"},
		{"10pm", "2026-12-26T22:00:00+01:00"},
		{"+30m", "2026-12-26T20:30:00+01:00"},
		{"+2h", "2026-12-26T22:00:00+01:00"},
		{"+1h30m", "2026-12-26T21:30:00+01:00"},
	}
	for _, tc := range cases {
		got := parseStartAt(tc.text, now)
		if got == nil || got.Format(time.RFC3339) != tc.want {
			t.Errorf("parseStartAt(%q) = %v, want %s", tc.text, got, tc.want)
		}
	}
	for _, bad := range []string{"", "today 9:00", "25:00", "12:60", "soon", "+0m", "tomorrow"} {
		if got := parseStartAt(bad, now); got != nil {
			t.Errorf("parseStartAt(%q) = %v, want nil", bad, got)
		}
	}
}

func TestFormatStartsAt(t *testing.T) {
	loc := time.FixedZone("test", 3600)
	now := time.Date(2026, 12, 26, 10, 0, 0, 0, loc)
	i18n.Set("en")
	if got := formatStartsAt(time.Date(2026, 12, 26, 22, 30, 0, 0, loc), now); got != "22:30" {
		t.Fatalf("same day = %q", got)
	}
	if got := formatStartsAt(time.Date(2026, 12, 28, 9, 5, 0, 0, loc), now); got != "Mon 09:05" {
		t.Fatalf("other day = %q", got)
	}
	i18n.Set("zh")
	if got := formatStartsAt(time.Date(2026, 12, 28, 9, 5, 0, 0, loc), now); got != "周一 09:05" {
		t.Fatalf("other day zh = %q", got)
	}
	i18n.Set("en")
}

func TestTitleAndRefs(t *testing.T) {
	if got := deriveTitleFromPrompt("  fix\n the   bug  "); got != "fix the bug" {
		t.Fatalf("title = %q", got)
	}
	if got := deriveTitleFromPrompt("fix it\n\nfiles[0]: /tmp/attachments/notes.txt"); got != "fix it" {
		t.Fatalf("title with refs = %q", got)
	}
	if got := deriveTitleFromPrompt("files[0]: /tmp/attachments/notes.txt"); got != "notes.txt" {
		t.Fatalf("attachment-only title = %q", got)
	}
	long := "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ"
	if got := deriveTitleFromPrompt(long); len([]rune(got)) != 41 || got[len(got)-3:] != "…" {
		t.Fatalf("long title = %q", got)
	}
	atts := []attachment{
		{Kind: "image", Path: "/tmp/a.png"},
		{Kind: "pdf", Path: "/tmp/b.pdf"},
		{Kind: "", Path: "/tmp/c.txt"},
	}
	if got := withRefs("hello", atts); got != "hello\n\nimages[0]: /tmp/a.png\npdf[1]: /tmp/b.pdf\nfiles[2]: /tmp/c.txt" {
		t.Fatalf("withRefs = %q", got)
	}
	if got := withRefs("", atts[:1]); got != "images[0]: /tmp/a.png" {
		t.Fatalf("withRefs empty = %q", got)
	}
}

func TestEnginesThere(t *testing.T) {
	here := []engineRow{{ID: "claude", Name: "Claude"}, {ID: "codex", Name: "Codex"}}
	f := false
	tr := true
	rows, missing := enginesThere(here, []remoteEngine{
		{ID: "claude", Installed: &tr},
		{ID: "new", Name: "New", Installed: &tr},
		{ID: "codex", Installed: &f},
	})
	if !missing["codex"] || missing["claude"] {
		t.Fatalf("missing = %v", missing)
	}
	if len(rows) != 3 || rows[2].ID != "new" {
		t.Fatalf("rows = %+v", rows)
	}
	_, none := enginesThere(here, nil)
	if len(none) != 0 {
		t.Fatalf("empty remote gates nothing: %v", none)
	}
}

func TestCelestialGrid(t *testing.T) {
	var counts [5]int
	for _, ink := range celestialGrid {
		if ink < celestialNone || ink > celestialAccent {
			t.Fatalf("ink out of range: %d", ink)
		}
		counts[ink]++
	}
	for _, ink := range []int{celestialSubtle, celestialMuted, celestialInk, celestialAccent} {
		if counts[ink] == 0 {
			t.Fatalf("ink %d has no dots: %v", ink, counts)
		}
	}
	if counts[celestialNone] == 0 {
		t.Fatalf("grid is full: %v", counts)
	}
}

func TestLocalizedPairOrdering(t *testing.T) {
	i18n.Set("zh")
	if got := cloneRowOnText("owner/repo", "dev"); got != "在 dev 上克隆 owner/repo" {
		t.Fatalf("zh cloneRowOn = %q", got)
	}
	if got := cloningOnText("owner/repo", "dev"); got != "正在 dev 上克隆 owner/repo" {
		t.Fatalf("zh cloningOn = %q", got)
	}
	if got := engineMissingOnText("claude", "dev"); got != "dev 上没有安装 claude。在那台机器上装好，或者换一个引擎。" {
		t.Fatalf("zh engineMissingOn = %q", got)
	}
	i18n.Set("en")
	if got := cloneRowOnText("owner/repo", "dev"); got != "Clone owner/repo on dev" {
		t.Fatalf("en cloneRowOn = %q", got)
	}
	if got := cloningOnText("owner/repo", "dev"); got != "Cloning owner/repo on dev" {
		t.Fatalf("en cloningOn = %q", got)
	}
	if got := engineMissingOnText("claude", "dev"); got != "claude is not installed on dev. Install it there, or pick another engine." {
		t.Fatalf("en engineMissingOn = %q", got)
	}
}

func TestFitSetAndPins(t *testing.T) {
	f := false
	tr := true
	e := &engineRow{ID: "claude", AcceptsModel: &tr, EffortLevels: []string{"low", "high"}}
	set := fitSet(e, engineSet{Engine: "claude", Model: " opus ", Effort: "max"})
	if set.Model != "opus" || set.Effort != "" {
		t.Fatalf("fit = %+v", set)
	}
	noModel := &engineRow{ID: "plain", AcceptsModel: &f, EffortLevels: []string{"high"}}
	if got := fitSet(noModel, engineSet{Engine: "plain", Model: "x", Effort: "high"}); got.Model != "" || got.Effort != "high" {
		t.Fatalf("no model fit = %+v", got)
	}
	if pins := setPins(engineSet{Model: " opus ", Effort: " high "}); pins.Model != "opus" || pins.Effort != "high" {
		t.Fatalf("pins = %+v", pins)
	}
	if got := formatModelLabel("claude", "claude-opus-4-5-20251101", nil); got != "Opus 4.5" {
		t.Fatalf("model label = %q", got)
	}
}
