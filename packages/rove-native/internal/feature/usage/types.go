package usage

type ScanProgress struct {
	Done  int `json:"done"`
	Total int `json:"total"`
}

type QuotaWindow struct {
	Kind     string   `json:"kind"`
	Label    string   `json:"label"`
	Percent  float64  `json:"percent"`
	ResetsAt *float64 `json:"resetsAt"`
}

type QuotaAccount struct {
	ID         string        `json:"id"`
	Label      string        `json:"label"`
	Source     string        `json:"source"`
	Also       []string      `json:"also"`
	Plan       string        `json:"plan"`
	Active     bool          `json:"active"`
	Stale      bool          `json:"stale"`
	Error      string        `json:"error"`
	Windows    []QuotaWindow `json:"windows"`
	CapturedAt float64       `json:"capturedAt"`
}

type QuotaUsage struct {
	Vendor     string         `json:"vendor"`
	Name       string         `json:"name"`
	Windows    []QuotaWindow  `json:"windows"`
	CapturedAt float64        `json:"capturedAt"`
	Accounts   []QuotaAccount `json:"accounts"`
	Via        string         `json:"via"`
}

type UsageReply struct {
	Usage []QuotaUsage `json:"usage"`
}

type TurnTally struct {
	InputTokens  float64 `json:"input_tokens"`
	OutputTokens float64 `json:"output_tokens"`
}

type TurnRecord struct {
	Vendor    string     `json:"vendor"`
	Model     string     `json:"model"`
	StartedAt float64    `json:"startedAt"`
	EndedAt   float64    `json:"endedAt"`
	Usage     *TurnTally `json:"usage"`
	Usd       *float64   `json:"usd"`
}

type TurnsReply struct {
	Turns   []TurnRecord `json:"turns"`
	Readers []string     `json:"readers"`
}

type CostPerMerged struct {
	Tau *float64 `json:"tau"`
	Usd *float64 `json:"usd"`
}

type Outcomes struct {
	Merged        int           `json:"merged"`
	Closed        int           `json:"closed"`
	Abandoned     int           `json:"abandoned"`
	CostPerMerged CostPerMerged `json:"costPerMerged"`
	Unpriced      int           `json:"unpriced"`
}

type DigestReply struct {
	Outcomes *Outcomes `json:"outcomes"`
}

type Use struct {
	Tokens         float64 `json:"tokens"`
	Output         float64 `json:"output"`
	Weighted       float64 `json:"weighted"`
	Cost           float64 `json:"cost"`
	UnpricedTokens float64 `json:"unpricedTokens"`
}

type ChildUse struct {
	TaskID string `json:"taskId"`
	Own    Use    `json:"own"`
}

type SessionUse struct {
	TaskID   string     `json:"taskId"`
	Own      Use        `json:"own"`
	Total    Use        `json:"total"`
	Children []ChildUse `json:"children"`
}

type EngineUse struct {
	Engine   string       `json:"engine"`
	Total    Use          `json:"total"`
	Untied   *Use         `json:"untied"`
	Sessions []SessionUse `json:"sessions"`
}

type SessionPeriods struct {
	Today []EngineUse `json:"today"`
	Week  []EngineUse `json:"week"`
}

type SessionsData struct {
	Sessions *SessionPeriods `json:"sessions"`
	Readers  []string        `json:"readers"`
	Scanning *ScanProgress   `json:"scanning"`
	Failed   bool            `json:"failed"`
}

type LedgerRow struct {
	Day            string  `json:"day"`
	Engine         string  `json:"engine"`
	Model          string  `json:"model"`
	Input          float64 `json:"input"`
	Output         float64 `json:"output"`
	CacheRead      float64 `json:"cacheRead"`
	CacheWrite     float64 `json:"cacheWrite"`
	Entries        float64 `json:"entries"`
	Cost           float64 `json:"cost"`
	UnpricedTokens float64 `json:"unpricedTokens"`
}

type LedgerSnapshot struct {
	Since     string      `json:"since"`
	Through   string      `json:"through"`
	ScannedAt float64     `json:"scannedAt"`
	Files     float64     `json:"files"`
	Rows      []LedgerRow `json:"rows"`
}

type RoveStats struct {
	Sessions  float64  `json:"sessions"`
	Turns     float64  `json:"turns"`
	TurnMs    float64  `json:"turnMs"`
	Since     *float64 `json:"since"`
	LinkedPrs float64  `json:"linkedPrs"`
}

type PriceSource struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type Prices struct {
	AsOf    string        `json:"asOf"`
	Sources []PriceSource `json:"sources"`
}

type StatsReply struct {
	Rove       *RoveStats      `json:"rove"`
	Tokens     *LedgerSnapshot `json:"tokens"`
	Scanning   *ScanProgress   `json:"scanning"`
	Error      *string         `json:"error"`
	WindowDays int             `json:"windowDays"`
	TurnLimit  int             `json:"turnLimit"`
	Prices     Prices          `json:"prices"`
}

type EngineRow struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type EngineList struct {
	Engines []EngineRow `json:"engines"`
}

type ReceiptSum struct {
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
}

type ReceiptDay struct {
	Day      string
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
	ByEngine map[string]float64
	Partial  bool
}

type ReceiptCutoff struct {
	Count int
	Day   string
}

type ReceiptModel struct {
	Engine   string
	Model    string
	Turns    int
	Tokens   float64
	Ms       float64
	Usd      float64
	Unpriced int
}

type ReceiptData struct {
	Days    []ReceiptDay
	Models  []ReceiptModel
	Cutoff  *ReceiptCutoff
	Readers []string
}
