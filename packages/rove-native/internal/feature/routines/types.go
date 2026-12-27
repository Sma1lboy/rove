package routines

import (
	"rove-native/internal/icons"
	"rove-native/internal/kit"
)

import (
	"strings"
)

type EventFilter struct {
	Branch string `json:"branch,omitempty"`
	Event  string `json:"event,omitempty"`
	Action string `json:"action,omitempty"`
}

type EventTrigger struct {
	Kind   string       `json:"kind"`
	Filter *EventFilter `json:"filter,omitempty"`
}

type Precheck struct {
	Command string `json:"command"`
}

type Script struct {
	Command string `json:"command"`
}

type Target struct {
	Kind   string `json:"kind"`
	TaskID string `json:"taskId"`
	TabID  string `json:"tabId"`
}

type Webhook struct {
	Secret string `json:"secret"`
}

type Automation struct {
	ID                string         `json:"id"`
	Name              string         `json:"name"`
	Repo              string         `json:"repo,omitempty"`
	WorkDir           string         `json:"workDir,omitempty"`
	Prompt            string         `json:"prompt"`
	Vendor            string         `json:"vendor,omitempty"`
	Model             string         `json:"model,omitempty"`
	ModelEffort       string         `json:"modelEffort,omitempty"`
	Schedule          string         `json:"schedule,omitempty"`
	EventTriggers     []EventTrigger `json:"eventTriggers,omitempty"`
	Precheck          *Precheck      `json:"precheck,omitempty"`
	Script            *Script        `json:"script,omitempty"`
	PersistentSession bool           `json:"persistentSession,omitempty"`
	NewConversation   bool           `json:"newConversation,omitempty"`
	Target            *Target        `json:"target,omitempty"`
	Webhook           *Webhook       `json:"webhook,omitempty"`
	EngineFallback    string         `json:"engineFallback,omitempty"`
	Enabled           bool           `json:"enabled"`
	NextRunAt         string         `json:"nextRunAt,omitempty"`
	LastOccurrenceAt  string         `json:"lastOccurrenceAt,omitempty"`
	CreatedAt         string         `json:"createdAt"`
	UpdatedAt         string         `json:"updatedAt"`
}

func (a Automation) HasEvent() bool {
	if len(a.EventTriggers) > 0 {
		return true
	}
	if a.Webhook != nil && a.Webhook.Secret != "" {
		return true
	}
	return false
}

func (a Automation) TriggerMode() string {
	sched, ev := a.Schedule != "", a.HasEvent()
	switch {
	case sched && ev:
		return "hybrid"
	case ev:
		return "event"
	}
	return "schedule"
}

func (a Automation) EventsText() string {
	if len(a.EventTriggers) == 0 {
		if a.HasEvent() {
			return "webhook"
		}
		return ""
	}
	parts := make([]string, 0, len(a.EventTriggers))
	for _, tr := range a.EventTriggers {
		parts = append(parts, formatEventTrigger(tr))
	}
	return strings.Join(parts, ", ")
}

func (a Automation) WebhookPath() string {
	return "/hooks/routines/" + a.ID
}

func formatEventTrigger(tr EventTrigger) string {
	f := tr.Filter
	if f == nil {
		return tr.Kind
	}
	var parts []string
	if f.Event != "" {
		if f.Action != "" {
			parts = append(parts, f.Event+"."+f.Action)
		} else {
			parts = append(parts, f.Event)
		}
	} else if f.Action != "" {
		parts = append(parts, f.Action)
	}
	if f.Branch != "" {
		parts = append(parts, f.Branch)
	}
	if len(parts) == 0 {
		return tr.Kind
	}
	return tr.Kind + " (" + strings.Join(parts, ", ") + ")"
}

type LastFailure struct {
	At     string `json:"at"`
	Reason string `json:"reason"`
}

type RoutinesReply struct {
	DefaultTaskVendor string                 `json:"defaultTaskVendor"`
	DirectoryVendor   string                 `json:"directoryVendor"`
	EngineFallback    string                 `json:"engineFallback"`
	Automations       []Automation           `json:"automations"`
	KeepsDaemonAlive  bool                   `json:"keepsDaemonAlive"`
	LastRunStatus     map[string]string      `json:"lastRunStatus"`
	LastFailure       map[string]LastFailure `json:"lastFailure"`
}

type RunResponse struct {
	Text string `json:"text"`
	At   string `json:"at"`
}

type PrecheckResult struct {
	ExitCode   *int    `json:"exitCode"`
	TimedOut   bool    `json:"timedOut"`
	Stdout     string  `json:"stdout"`
	Stderr     string  `json:"stderr"`
	DurationMs float64 `json:"durationMs"`
}

type SkipVerdict struct {
	Reason string `json:"reason"`
}

type Run struct {
	ID             string          `json:"id"`
	AutomationID   string          `json:"automationId"`
	EngineModel    string          `json:"engineModel"`
	EngineSwitch   string          `json:"engineSwitch"`
	Engine         string          `json:"engine"`
	RunNumber      int             `json:"runNumber"`
	ScheduledFor   string          `json:"scheduledFor"`
	Status         string          `json:"status"`
	Trigger        string          `json:"trigger"`
	Event          string          `json:"event"`
	TaskID         string          `json:"taskId"`
	TabID          string          `json:"tabId"`
	PrecheckResult *PrecheckResult `json:"precheckResult"`
	Blocked        *SkipVerdict    `json:"blocked"`
	Error          string          `json:"error"`
	At             string          `json:"at"`
	DeliveryStatus string          `json:"deliveryStatus"`
	Response       *RunResponse    `json:"response"`
}

type RunsReply struct {
	Runs []Run `json:"runs"`
}

type PreviewReply struct {
	Runs     []string `json:"runs"`
	TimeZone string   `json:"timeZone"`
	Computer string   `json:"computer"`
}

type Engine struct {
	ID           string               `json:"id"`
	Name         string               `json:"name"`
	Models       []kit.EngineModel    `json:"models"`
	EffortLevels []string             `json:"effortLevels"`
	AcceptsModel *bool                `json:"acceptsModel"`
	Icon         *icons.RawEngineIcon `json:"icon"`
	mark         icons.EngineIcon
}
