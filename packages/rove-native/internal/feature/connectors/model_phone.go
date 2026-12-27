package connectors

import (
	"time"

	"rove-native/internal/kit"
)

func (m *model) loadPhones() {
	m.schedule("phones", func() {
		var list phoneList
		err := m.call("phone.list", map[string]any{}, &list, 15*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Loaded = true
				if err != nil {
					v.Err = kit.ErrorText(err)
					return
				}
				v.Err = ""
				v.Phones = list.Phones
				v.Pushed = list.Pushed
			})
			m.afterStatus()
		})
	})
}

func (m *model) updatePhones(fn func(*phoneView)) {
	v := m.Phones.Peek()
	fn(&v)
	m.Phones.Set(v)
}

func (m *model) phoneShowPair() {
	seq := m.Phones.Peek().Seq + 1
	m.updatePhones(func(v *phoneView) {
		v.Seq = seq
		v.Open = true
		v.Pairing = nil
		v.QR = nil
	})
	go func() {
		var pairing phonePairing
		err := m.call("phone.pair", map[string]any{}, &pairing, 30*time.Second)
		m.ui(func() {
			if cur := m.Phones.Peek(); cur.Seq != seq || !cur.Open {
				return
			}
			if err != nil {
				m.updatePhones(func(v *phoneView) { v.Open = false })
				kit.Toast(m.ctx, "error", fillT("connectors.phoneFailed", "error", kit.ErrorText(err)))
				return
			}
			m.updatePhones(func(v *phoneView) {
				v.Pairing = &pairing
				v.QR = makeQR(pairing.Link)
			})
			m.loadPhones()
		})
	}()
}

func (m *model) phoneHidePair() {
	m.updatePhones(func(v *phoneView) {
		v.Open = false
		v.Pairing = nil
		v.QR = nil
	})
}

func (m *model) phoneCopyLink(link string) {
	if m.ctx == nil || link == "" {
		return
	}
	m.ctx.WriteClipboard(link)
	m.updatePhones(func(v *phoneView) { v.LinkCopied = true })
	m.ctx.After(1500*time.Millisecond, func() {
		m.updatePhones(func(v *phoneView) { v.LinkCopied = false })
	})
}

func (m *model) phoneForget(device string) {
	if m.Phones.Peek().Forgetting != "" {
		return
	}
	m.updatePhones(func(v *phoneView) { v.Forgetting = device })
	go func() {
		err := m.outcome("phone.forget", map[string]any{"device": device}, 20*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Forgetting = ""
				v.ConfirmDevice = ""
			})
			if err != nil {
				kit.Toast(m.ctx, "error", fillT("connectors.phoneForgetFailed", "error", kit.ErrorText(err)))
			}
			m.loadPhones()
		})
	}()
}
