package usage

import (
	"encoding/json"
	"time"

	"github.com/egoist/mygo/ui"

	"rove-native/internal/bridge"
	"rove-native/internal/kit"
)

// settle records a finished read and reports whether it has a reply to take.
func settle(err error, has bool, errText *ui.Signal[string], stale, loaded *ui.Signal[bool]) bool {
	if err != nil {
		errText.Set(kit.ErrorText(err))
		stale.Set(has)
		loaded.Set(true)
		return false
	}
	errText.Set("")
	stale.Set(false)
	loaded.Set(true)
	return true
}

// read runs one request per key at a time; done runs on the UI thread.
func read[T any](m *Model, key string, timeout time.Duration, op string, args any, done func(T, error)) {
	if !m.begin(key) {
		return
	}
	kit.Go(m.app, timeout, op, args, func(reply T, err error) {
		m.end(key)
		done(reply, err)
	})
}

func (m *Model) loadPrefs() {
	m.mu.Lock()
	gen := m.prefGen
	m.mu.Unlock()
	read(m, "prefs", 15*time.Second, "prefs.get", nil, func(raw bridge.PrefsReply, err error) {
		m.mu.Lock()
		edited := m.prefGen != gen || m.loading["pref:usageShow"] || m.loading["pref:usageMaskNames"]
		m.mu.Unlock()
		if err != nil || edited {
			return
		}
		show := raw.String("usageShow")
		if show != "left" {
			show = "used"
		}
		masked := false
		if b, ok := raw.Prefs["usageMaskNames"]; ok {
			_ = json.Unmarshal(b, &masked)
		}
		m.Show.Set(show)
		m.Masked.Set(masked)
	})
}

func (m *Model) loadReceipt() {
	read(m, "receipt", 20*time.Second, "usage.receipt", map[string]any{"sinceDays": receiptDays}, func(data ReceiptData, err error) {
		if kit.ErrorCode(err) != "UNKNOWN_OP" {
			m.takeReceipt(data, err)
			return
		}
		args := map[string]any{"sinceDays": receiptDays, "limit": receiptTurns}
		read(m, "receipt", 20*time.Second, "turns.list", args, func(reply TurnsReply, err error) {
			m.takeReceipt(buildReceipt(reply, time.Now(), receiptDays, receiptTurns), err)
		})
	})
}

func (m *Model) takeReceipt(data ReceiptData, err error) {
	if settle(err, len(m.Receipt.Peek().Days) > 0, m.ReceiptErr, m.ReceiptStale, m.ReceiptLoaded) {
		m.Receipt.Set(data)
	}
}

func (m *Model) loadQuota() {
	read(m, "quota", 15*time.Second, "usage.get", map[string]any{}, func(reply UsageReply, err error) {
		if settle(err, len(m.Quota.Peek()) > 0, m.QuotaErr, m.QuotaStale, m.QuotaLoaded) {
			m.Quota.Set(reply.Usage)
		}
	})
}

func (m *Model) loadEngines() {
	read(m, "engines", 15*time.Second, "engines.list", map[string]any{"all": true}, func(reply EngineList, err error) {
		if err == nil {
			m.Engines.Set(reply.Engines)
		}
	})
}

func (m *Model) loadOutcomes() {
	args := map[string]any{"sinceDays": receiptDays}
	take := func(reply DigestReply, err error) {
		if settle(err, m.Outcomes.Peek() != nil, m.OutcomesErr, m.OutcomesStale, m.OutcomesLoaded) {
			m.Outcomes.Set(reply.Outcomes)
		}
	}
	read(m, "outcomes", 20*time.Second, "usage.outcomes", args, func(reply DigestReply, err error) {
		if kit.ErrorCode(err) == "UNKNOWN_OP" {
			read(m, "outcomes", 20*time.Second, "repo.digest", args, take)
			return
		}
		take(reply, err)
	})
}

func (m *Model) loadSessions() {
	read(m, "sessions", 20*time.Second, "usage.sessions", map[string]any{}, func(reply SessionsData, err error) {
		old := kit.ErrorCode(err) == "UNKNOWN_OP"
		m.SessionsOld.Set(old)
		m.setScanRun(&m.sessScan, err == nil && !reply.Failed && (reply.Sessions == nil || reply.Scanning != nil))
		if settle(err, m.Sessions.Peek() != nil, m.SessionsErr, m.SessionsStale, m.SessionsLoaded) {
			m.Sessions.Set(&reply)
		}
	})
}

func (m *Model) loadStats() {
	read(m, "stats", 25*time.Second, "usage.stats", map[string]any{}, func(reply StatsReply, err error) {
		m.StatsRefused.Set(kit.ErrorCode(err) == "LOCAL_ONLY")
		m.setScanRun(&m.statScan, err == nil && reply.Error == nil && (reply.Tokens == nil || reply.Scanning != nil))
		if settle(err, m.Stats.Peek() != nil, m.StatsErr, m.StatsStale, m.StatsLoaded) {
			m.Stats.Set(&reply)
		}
	})
}
