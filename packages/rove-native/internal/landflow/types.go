package landflow

type Keeps struct {
	Why   string   `json:"why"`
	Files []string `json:"files"`
}

type PR struct {
	State      string `json:"state"`
	Number     int    `json:"number"`
	Repo       string `json:"repo"`
	Base       string `json:"base"`
	NewCommits *int   `json:"newCommits"`
	Reason     string `json:"reason"`
}

type RepoPreflight struct {
	Name       string   `json:"name"`
	Status     string   `json:"status"`
	Branch     string   `json:"branch"`
	LandedOn   string   `json:"landedOn"`
	Ahead      int      `json:"ahead"`
	Refusal    string   `json:"refusal"`
	Message    string   `json:"message"`
	BaseDir    string   `json:"baseDir"`
	DirtyFiles []string `json:"dirtyFiles"`
	Conflicts  []string `json:"conflicts"`
	Keeps      *Keeps   `json:"keeps"`
	Landed     bool     `json:"landed"`
}

type Preflight struct {
	Branch     string          `json:"branch"`
	LandedOn   string          `json:"landedOn"`
	Ahead      int             `json:"ahead"`
	BaseDirty  bool            `json:"baseDirty"`
	Landed     bool            `json:"landed"`
	Refusal    string          `json:"refusal"`
	Message    string          `json:"message"`
	BaseDir    string          `json:"baseDir"`
	DirtyFiles []string        `json:"dirtyFiles"`
	Conflicts  []string        `json:"conflicts"`
	Repos      []RepoPreflight `json:"repos"`
	PRs        []PR            `json:"prs"`
	Keeps      *Keeps          `json:"keeps"`
}

type Residue struct {
	Path   string `json:"path"`
	Reason string `json:"reason"`
}

type WorktreeCleanup struct {
	Removed bool     `json:"removed"`
	Reason  string   `json:"reason"`
	Residue *Residue `json:"residue"`
}

type BranchKept struct {
	Reason string `json:"reason"`
}

type RepoResult struct {
	Name       string           `json:"name"`
	Status     string           `json:"status"`
	Branch     string           `json:"branch"`
	LandedOn   string           `json:"landedOn"`
	Ahead      int              `json:"ahead"`
	Commit     string           `json:"commit"`
	Error      string           `json:"error"`
	Code       string           `json:"code"`
	Worktree   *WorktreeCleanup `json:"worktree"`
	BranchKept *BranchKept      `json:"branchKept"`
}

type PublishedRepo struct {
	Name   string `json:"name"`
	Branch string `json:"branch"`
	Pushed bool   `json:"pushed"`
	PR     *struct {
		URL string `json:"url"`
	} `json:"pr"`
	PrError   string `json:"prError"`
	Error     string `json:"error"`
	Unchanged bool   `json:"unchanged"`
}

type Published struct {
	Branch       string          `json:"branch"`
	PrURL        string          `json:"prUrl"`
	PrError      string          `json:"prError"`
	Repos        []PublishedRepo `json:"repos"`
	OthersUnread bool            `json:"othersUnread"`
}

type LandReply struct {
	Branch     string           `json:"branch"`
	Strategy   string           `json:"strategy"`
	LandedOn   string           `json:"landedOn"`
	Commit     string           `json:"commit"`
	Worktree   *WorktreeCleanup `json:"worktree"`
	BranchKept *BranchKept      `json:"branchKept"`
	Repos      []RepoResult     `json:"repos"`
	Published  *Published       `json:"published"`
}
