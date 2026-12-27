package chat

type rewindPart struct {
	Available bool   `json:"available"`
	Reason    string `json:"reason"`
}

type rewindFile struct {
	Path    string `json:"path"`
	Change  string `json:"change"`
	Owner   string `json:"owner"`
	Reverts bool   `json:"reverts"`
	Staged  bool   `json:"staged"`
	Added   *int   `json:"added"`
	Removed *int   `json:"removed"`
}

type rewindLarge struct {
	Count int      `json:"count"`
	Names []string `json:"names"`
}

type rewindFiles struct {
	Available bool         `json:"available"`
	Reason    string       `json:"reason"`
	Token     string       `json:"token"`
	Commits   int          `json:"commits"`
	Pushed    int          `json:"pushed"`
	List      []rewindFile `json:"list"`
	Old       bool         `json:"old"`
	Large     *rewindLarge `json:"large"`
	Repos     []string     `json:"repos"`
	Cut       *int         `json:"cut"`
	Aside     []string     `json:"aside"`
}

type rewindPreview struct {
	Running      bool        `json:"running"`
	Commands     bool        `json:"commands"`
	Conversation rewindPart  `json:"conversation"`
	Files        rewindFiles `json:"files"`
}

type rewindSetAside struct {
	ID   string `json:"id"`
	Text string `json:"text"`
}

type rewindReply struct {
	Text   string           `json:"text"`
	Files  []rewindFile     `json:"files"`
	Queued []rewindSetAside `json:"queued"`
	Aside  []string         `json:"aside"`
}
