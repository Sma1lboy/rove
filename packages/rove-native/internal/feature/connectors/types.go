package connectors

import "github.com/egoist/mygo/ui"

type githubLogin struct {
	State string `json:"state"`
	Code  string `json:"code"`
	URL   string `json:"url"`
	Error string `json:"error"`
}

type githubSSH struct {
	OK     bool   `json:"ok"`
	User   string `json:"user"`
	Detail string `json:"detail"`
}

type githubStatus struct {
	Git        *string      `json:"git"`
	Gh         *string      `json:"gh"`
	Account    *string      `json:"account"`
	AuthDetail string       `json:"authDetail"`
	Protocol   *string      `json:"protocol"`
	GitUsesGh  bool         `json:"gitUsesGh"`
	SSH        githubSSH    `json:"ssh"`
	Login      *githubLogin `json:"login"`
}

type githubProbe struct {
	Status  *githubStatus `json:"status"`
	Reason  string        `json:"reason"`
	Message string        `json:"message"`
}

type chatHealthWire struct {
	State string `json:"state"`
	Fault string `json:"fault"`
}

type chatStatus struct {
	ID          string          `json:"id"`
	Connectable bool            `json:"connectable"`
	Connected   bool            `json:"connected"`
	Health      *chatHealthWire `json:"health"`
	Since       string          `json:"since"`
	Account     string          `json:"account"`
	Owner       string          `json:"owner"`
	BotTaskID   string          `json:"botTaskId"`
	BotName     string          `json:"botName"`
	Allow       []string        `json:"allow"`
	Tone        *string         `json:"tone"`
}

type chatList struct {
	Connectors []chatStatus `json:"connectors"`
}

type phonePairing struct {
	Code      string `json:"code"`
	Link      string `json:"link"`
	Device    string `json:"device"`
	Server    string `json:"server"`
	ExpiresAt string `json:"expiresAt"`
}

type pairedPhone struct {
	Device     string `json:"device"`
	PairedAt   string `json:"pairedAt"`
	LastSeenAt string `json:"lastSeenAt"`
	UserAgent  string `json:"userAgent"`
	Connected  bool   `json:"connected"`
}

type phoneList struct {
	Phones []pairedPhone `json:"phones"`
	Pushed bool          `json:"pushed"`
}

type e2bStatus struct {
	Key    *string `json:"key"`
	Github *bool   `json:"github"`
}

type machineRow struct {
	Alias       string  `json:"alias"`
	HostLabel   string  `json:"hostLabel"`
	Address     string  `json:"address"`
	State       string  `json:"state"`
	Version     *string `json:"version"`
	Reason      *string `json:"reason"`
	Behind      bool    `json:"behind"`
	Sandbox     bool    `json:"sandbox"`
	Relay       bool    `json:"relay"`
	CloseFailed string  `json:"closeFailed"`
}

type machineAddStep struct {
	Step         string   `json:"step"`
	Alias        string   `json:"alias"`
	Version      *string  `json:"version"`
	Target       string   `json:"target"`
	Fingerprints []string `json:"fingerprints"`
	Reason       string   `json:"reason"`
	Detail       string   `json:"detail"`
}

type machinesList struct {
	Machines  []machineRow `json:"machines"`
	Sandboxes []string     `json:"sandboxes"`
}

type inboxAddress struct {
	URL       string `json:"url"`
	Recipient string `json:"recipient"`
	Server    string `json:"server"`
}

type inboxBot struct {
	ID        string `json:"id"`
	CreatedAt string `json:"createdAt"`
	Name      string `json:"name"`
	Ready     bool   `json:"ready"`
	TaskID    string `json:"taskId"`
}

type inboxWebhook struct {
	Mode  string `json:"mode"`
	Since string `json:"since"`
}

type inboxRecent struct {
	At       string `json:"at"`
	Accepted bool   `json:"accepted"`
	Reason   string `json:"reason"`
}

type inboxLast24h struct {
	Accepted int `json:"accepted"`
	Rejected int `json:"rejected"`
}

type inboxToken struct {
	ID          string        `json:"id"`
	Name        string        `json:"name"`
	Icon        *string       `json:"icon"`
	Agent       bool          `json:"agent"`
	RoutineID   *string       `json:"routineId"`
	RoutineName *string       `json:"routineName"`
	Bot         *inboxBot     `json:"bot"`
	Pending     bool          `json:"pending"`
	NoToken     bool          `json:"noToken"`
	Webhook     *inboxWebhook `json:"webhook"`
	IssuedAt    *string       `json:"issuedAt"`
	Rate        float64       `json:"rate"`
	Burst       int           `json:"burst"`
	Daily       *int          `json:"daily"`
	ExpiresAt   *string       `json:"expiresAt"`
	CreatedAt   string        `json:"createdAt"`
	LastUsedAt  *string       `json:"lastUsedAt"`
	Last24h     inboxLast24h  `json:"last24h"`
	Recent      []inboxRecent `json:"recent"`
	TaskID      *string       `json:"taskId"`
}

type inboxStatus struct {
	Features []string      `json:"features"`
	Address  *inboxAddress `json:"address"`
	Tokens   []inboxToken  `json:"tokens"`
}

type inboxCreated struct {
	ID            string        `json:"id"`
	Name          string        `json:"name"`
	Token         string        `json:"token"`
	URL           string        `json:"url"`
	Recipient     string        `json:"recipient"`
	Command       string        `json:"command"`
	Prompt        string        `json:"prompt"`
	Bot           *inboxBot     `json:"bot"`
	Webhook       *inboxWebhook `json:"webhook"`
	WebhookURL    string        `json:"webhookUrl"`
	WebhookSecret string        `json:"webhookSecret"`
}

type webhookMade struct {
	ID            string        `json:"id"`
	Name          string        `json:"name"`
	Webhook       *inboxWebhook `json:"webhook"`
	WebhookURL    string        `json:"webhookUrl"`
	WebhookSecret string        `json:"webhookSecret"`
	Bot           *inboxBot     `json:"bot"`
}

type mcpStatus struct {
	Enabled         bool    `json:"enabled"`
	Running         bool    `json:"running"`
	Host            string  `json:"host"`
	ConfiguredPort  int     `json:"configuredPort"`
	Port            *int    `json:"port"`
	EndpointURL     *string `json:"endpointUrl"`
	Mode            string  `json:"mode"`
	TokenConfigured bool    `json:"tokenConfigured"`
	LastError       *string `json:"lastError"`
}

type mcpTokenReply struct {
	Token       string `json:"token"`
	EndpointURL string `json:"endpointUrl"`
}

type ghView struct {
	Loaded     bool
	Probe      githubProbe
	Err        string
	Busy       bool
	Error      string
	Confirming bool
}

type phoneView struct {
	Loaded        bool
	Err           string
	Phones        []pairedPhone
	Pushed        bool
	Open          bool
	Pairing       *phonePairing
	QR            *ui.Bitmap
	Busy          bool
	Error         string
	ConfirmDevice string
}

type chatView struct {
	Loaded       bool
	Err          string
	Rows         []chatStatus
	BusyID       string
	Error        string
	Notice       string
	DisconnectID string
}

type e2bView struct {
	Loaded     bool
	Err        string
	Status     e2bStatus
	Busy       bool
	Error      string
	Confirming bool
}

type machinesView struct {
	Loaded     bool
	Err        string
	Rows       []machineRow
	Probes     map[string]githubProbe
	Refreshing bool
	Busy       string
	Error      string
	Notice     string
}

type inboxView struct {
	Loaded  bool
	Err     string
	Status  inboxStatus
	Busy    bool
	Error   string
	Confirm string
	Notice  string
}

type mcpView struct {
	Loaded        bool
	Err           string
	Status        mcpStatus
	Busy          bool
	Error         string
	ConfirmRotate bool
	Token         string
	Notice        string
}
