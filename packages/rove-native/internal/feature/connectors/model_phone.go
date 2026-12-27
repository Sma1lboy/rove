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
				} else {
					v.Err = ""
					v.Phones = list.Phones
					v.Pushed = list.Pushed
				}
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
	if m.Phones.Peek().Busy {
		return
	}
	m.updatePhones(func(v *phoneView) {
		v.Open = true
		v.Pairing = nil
		v.QR = nil
		v.Busy = true
		v.Error = ""
	})
	go func() {
		var pairing phonePairing
		err := m.call("phone.pair", map[string]any{}, &pairing, 30*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Busy = false
				if err != nil {
					v.Open = false
					v.Error = fillT("connectors.phoneFailed", "error", kit.ErrorText(err))
					return
				}
				v.Error = ""
				v.Pairing = &pairing
				v.QR = makeQR(pairing.Link)
			})
			if err == nil {
				m.loadPhones()
			}
		})
	}()
}

func (m *model) phoneHidePair() {
	m.updatePhones(func(v *phoneView) {
		v.Open = false
		v.Pairing = nil
		v.QR = nil
		v.Error = ""
	})
}

func (m *model) phoneForget(device string) {
	if m.Phones.Peek().Busy {
		return
	}
	m.updatePhones(func(v *phoneView) { v.Busy = true; v.Error = "" })
	go func() {
		var reply struct {
			Forgotten bool `json:"forgotten"`
		}
		err := m.call("phone.forget", map[string]any{"device": device}, &reply, 20*time.Second)
		m.ui(func() {
			m.updatePhones(func(v *phoneView) {
				v.Busy = false
				v.ConfirmDevice = ""
				if err != nil {
					v.Error = fillT("connectors.phoneForgetFailed", "error", kit.ErrorText(err))
				}
			})
			m.loadPhones()
		})
	}()
}
