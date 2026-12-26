package usage

import (
	"context"
	"errors"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
)

func TestQuotaGroupsAndWindows(t *testing.T) {
	now := float64(time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local).UnixMilli())
	resetA := now + 2*3600_000
	resetB := resetA + 60_000
	rows := []QuotaUsage{
		{
			Vendor: "claude", Name: "Claude", CapturedAt: now,
			Accounts: []QuotaAccount{
				{ID: "a", Label: "jackson@example.com", Source: "direct", Active: true, Windows: []QuotaWindow{
					{Kind: "session", Label: "5h", Percent: 61, ResetsAt: &resetA},
					{Kind: "weekly_all", Label: "7d", Percent: 42, ResetsAt: &resetA},
				}},
				{ID: "b", Label: "", Source: "profile", Windows: []QuotaWindow{
					{Kind: "session", Label: "5h", Percent: 80, ResetsAt: &resetB},
				}},
				{ID: "c", Label: "dead@example.com", Source: "magpie", Error: "expired", Windows: nil},
				{ID: "d", Label: "empty@example.com", Source: "direct"},
			},
		},
		{
			Vendor: "codex", Name: "Codex", Windows: []QuotaWindow{
				{Kind: "session", Label: "5h", Percent: 95, ResetsAt: &resetA},
			},
		},
	}
	groups := quotaGroups(rows, now, "used")
	if len(groups) != 2 {
		t.Fatalf("groups = %d", len(groups))
	}
	claude := groups[0]
	if len(claude.Accounts) != 3 {
		t.Fatalf("accounts = %d, want 3 (empty skipped)", len(claude.Accounts))
	}
	if claude.Accounts[0].Windows[0].PercentText != "61%" || claude.Accounts[0].Windows[0].Tone != "ok" {
		t.Fatalf("window view = %+v", claude.Accounts[0].Windows[0])
	}
	if claude.Accounts[0].Windows[1].ResetText != "" {
		t.Fatalf("duplicate reset should be cleared: %q", claude.Accounts[0].Windows[1].ResetText)
	}
	if claude.Accounts[0].Windows[0].ResetText == "" {
		t.Fatal("first reset should remain")
	}
	if claude.Accounts[1].Windows[0].Tone != "warn" {
		t.Fatalf("80%% tone = %q, want warn", claude.Accounts[1].Windows[0].Tone)
	}
	if claude.Accounts[2].Error != "expired" {
		t.Fatal("error account should be kept")
	}
	left := quotaGroups(rows, now, "left")
	if left[0].Accounts[0].Windows[0].PercentText != "39%" {
		t.Fatalf("left percent = %q", left[0].Accounts[0].Windows[0].PercentText)
	}
	if groups[1].Accounts[0].ID != "direct" || !groups[1].Accounts[0].Active {
		t.Fatalf("legacy fallback = %+v", groups[1].Accounts[0])
	}
}

func TestRunwayAndFormatting(t *testing.T) {
	now := float64(time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local).UnixMilli())
	reset := now + 2*3600_000
	at, ok := runwayFull(QuotaWindow{Label: "5h", Percent: 80, ResetsAt: &reset}, now)
	if !ok || at <= now || at >= reset {
		t.Fatalf("runway at=%v ok=%v", at, ok)
	}
	full, ok := runwayFull(QuotaWindow{Label: "5h", Percent: 100, ResetsAt: &reset}, now)
	if !ok || full != now {
		t.Fatalf("expected full at %v %v", full, ok)
	}
	if _, ok := runwayFull(QuotaWindow{Label: "5h", Percent: 20, ResetsAt: &reset}, now); ok {
		t.Fatal("slow consumption lasts past reset")
	}
	if _, ok := runwayFull(QuotaWindow{Label: "month", Percent: 50, ResetsAt: &reset}, now); ok {
		t.Fatal("non hour/day labels have no runway")
	}
	if got := maskName("jackson@example.com"); got != "ja•••@example.com" {
		t.Fatalf("mask = %q", got)
	}
	if got := compactTokens(950); got != "950" {
		t.Fatalf("compact 950 = %q", got)
	}
	if got := compactTokens(9500); got != "9.5k" {
		t.Fatalf("compact 9500 = %q", got)
	}
	if got := compactTokens(1_500_000); got != "1.5M" {
		t.Fatalf("compact 1.5M = %q", got)
	}
	if got := usdText(12.345); got != "$12.35" {
		t.Fatalf("usd <100 = %q", got)
	}
	if got := usdText(1234); got != "$1,234" {
		t.Fatalf("usd >=100 = %q", got)
	}
	if got := sumUsd(0, 3); got != "—" {
		t.Fatalf("sumUsd unpriced only = %q", got)
	}
	if got := sumUsd(1.5, 2); got != "≥$1.50" {
		t.Fatalf("sumUsd = %q", got)
	}
	if got := percentText(0.995); got != "99.5%" {
		t.Fatalf("percent 0.995 = %q", got)
	}
	if got := percentText(0.004); got != "<1%" {
		t.Fatalf("percent 0.004 = %q", got)
	}
	if got := formatDuration(3_900_000); got != "1h 5m" {
		t.Fatalf("duration = %q", got)
	}
	if got := spanText(86_400_000 + 2*3_600_000); got != "1d 2h" && got != "1 天 2 小时" {
		t.Fatalf("span = %q", got)
	}
}

func TestStatsSummary(t *testing.T) {
	rows := []LedgerRow{
		{Day: "2026-12-24", Engine: "claude", Input: 100, Output: 50, CacheRead: 50, Cost: 1, UnpricedTokens: 10},
		{Day: "2026-12-26", Engine: "codex", Input: 10, Output: 20, CacheWrite: 70, Cost: 2},
		{Day: "2026-12-26", Engine: "claude", Input: 5, Output: 5, Cost: 0.5},
	}
	sum := summarize(rows, "2026-12-24", "2026-12-26")
	if len(sum.Days) != 3 {
		t.Fatalf("days = %d", len(sum.Days))
	}
	if sum.Total.Tokens != 310 || sum.ActiveDays != 2 {
		t.Fatalf("total = %+v active = %d", sum.Total, sum.ActiveDays)
	}
	if sum.Busiest == nil || sum.Busiest.Day != "2026-12-24" {
		t.Fatalf("busiest = %+v", sum.Busiest)
	}
	if len(sum.Engines) != 2 || sum.Engines[0].Engine != "claude" {
		t.Fatalf("engines = %+v", sum.Engines)
	}
	share := cacheShare(sum.Total)
	if share == nil || *share <= 0 || *share >= 1 {
		t.Fatalf("cache share = %v", share)
	}
	if heatLevel(0, 100) != 0 || heatLevel(1, 100) != 1 || heatLevel(100, 100) != 4 {
		t.Fatal("heat levels wrong")
	}
}

func TestReceiptWindowAndModels(t *testing.T) {
	now := time.Date(2026, 12, 26, 12, 0, 0, 0, time.Local)
	usd := 0.5
	start := now.Add(-24 * time.Hour).UnixMilli()
	turns := TurnsReply{
		Readers: []string{"claude"},
		Turns: []TurnRecord{
			{Vendor: "claude", Model: "claude/sonnet", StartedAt: float64(start), EndedAt: float64(start + 60_000), Usage: &TurnTally{InputTokens: 1000, OutputTokens: 500}, Usd: &usd},
			{Vendor: "codex", Model: "gpt-5", StartedAt: float64(start + 10_000), EndedAt: float64(start + 40_000), Usage: &TurnTally{InputTokens: 200, OutputTokens: 100}},
			{Vendor: "codex", Model: "<synthetic>", StartedAt: float64(start), EndedAt: float64(start), Usage: &TurnTally{}},
		},
	}
	data := buildReceipt(turns, now, 3, 2)
	if len(data.Days) != 3 {
		t.Fatalf("days = %d", len(data.Days))
	}
	if data.Cutoff == nil || data.Cutoff.Count != 3 || !data.Days[0].Partial {
		t.Fatalf("cutoff = %+v days0=%+v", data.Cutoff, data.Days[0])
	}
	var total ReceiptSum
	for _, d := range data.Days {
		total.Turns += d.Turns
		total.Tokens += d.Tokens
		total.Ms += d.Ms
		total.Usd += d.Usd
		total.Unpriced += d.Unpriced
	}
	if total.Turns != 3 || total.Tokens != 1800 || total.Unpriced != 2 {
		t.Fatalf("total = %+v", total)
	}
	if len(data.Models) != 2 || data.Models[0].Model != "sonnet" || data.Models[0].Tokens != 1500 {
		t.Fatalf("models = %+v", data.Models)
	}
	if data.Models[0].Engine != "claude" || data.Models[1].Model != "gpt-5" {
		t.Fatalf("model normalize = %+v", data.Models)
	}
}

type testPost struct {
	mu sync.Mutex
	q  []func()
}

func (p *testPost) post(f func()) {
	p.mu.Lock()
	p.q = append(p.q, f)
	p.mu.Unlock()
}

func (p *testPost) drain() {
	for {
		p.mu.Lock()
		if len(p.q) == 0 {
			p.mu.Unlock()
			return
		}
		f := p.q[0]
		p.q = p.q[1:]
		p.mu.Unlock()
		f()
	}
}

func TestQuotaLoadDedupe(t *testing.T) {
	release := make(chan struct{})
	started := make(chan struct{}, 1)
	var calls atomic.Int32
	var tp testPost
	m := &Model{
		post:        tp.post,
		loading:     map[string]bool{},
		Quota:       ui.NewSignalFunc([]QuotaUsage(nil), nil),
		QuotaErr:    ui.NewSignal(""),
		QuotaStale:  ui.NewSignal(false),
		QuotaLoaded: ui.NewSignal(false),
		request: func(ctx context.Context, op string, args any, out any) error {
			calls.Add(1)
			started <- struct{}{}
			<-release
			rows := out.(*UsageReply)
			rows.Usage = []QuotaUsage{{Vendor: "claude", Name: "Claude"}}
			return nil
		},
	}
	m.loadQuota()
	<-started
	m.loadQuota()
	m.loadQuota()
	close(release)
	deadline := time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		tp.drain()
		if m.QuotaLoaded.Peek() {
			break
		}
		time.Sleep(time.Millisecond)
	}
	if calls.Load() != 1 {
		t.Fatalf("requests = %d, want 1 while in flight", calls.Load())
	}
	if !m.QuotaLoaded.Peek() || len(m.Quota.Peek()) != 1 {
		t.Fatalf("quota not applied: loaded=%v rows=%+v", m.QuotaLoaded.Peek(), m.Quota.Peek())
	}
	m.loadQuota()
	deadline = time.Now().Add(time.Second)
	for time.Now().Before(deadline) {
		tp.drain()
		m.mu.Lock()
		busy := m.loading["quota"]
		m.mu.Unlock()
		if !busy && calls.Load() == 2 {
			break
		}
		time.Sleep(time.Millisecond)
	}
	tp.drain()
}

func TestQuotaLoadKeepsDataOnError(t *testing.T) {
	var fail atomic.Bool
	var tp testPost
	m := &Model{
		post:        tp.post,
		loading:     map[string]bool{},
		Quota:       ui.NewSignalFunc([]QuotaUsage(nil), nil),
		QuotaErr:    ui.NewSignal(""),
		QuotaStale:  ui.NewSignal(false),
		QuotaLoaded: ui.NewSignal(false),
		request: func(ctx context.Context, op string, args any, out any) error {
			if fail.Load() {
				return errors.New("boom")
			}
			if rows, ok := out.(*UsageReply); ok {
				rows.Usage = []QuotaUsage{{Vendor: "claude", Name: "Claude"}}
			}
			return nil
		},
	}
	m.loadQuota()
	deadline := time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		tp.drain()
		if m.QuotaLoaded.Peek() {
			break
		}
		time.Sleep(time.Millisecond)
	}
	fail.Store(true)
	m.loadQuota()
	deadline = time.Now().Add(2 * time.Second)
	for time.Now().Before(deadline) {
		tp.drain()
		if m.QuotaStale.Peek() {
			break
		}
		time.Sleep(time.Millisecond)
	}
	tp.drain()
	if m.QuotaErr.Peek() != "boom" || len(m.Quota.Peek()) != 1 {
		t.Fatalf("error=%q rows=%d", m.QuotaErr.Peek(), len(m.Quota.Peek()))
	}
}
