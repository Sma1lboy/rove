// Package agentua names a device from its user agent, as rove-web does.
package agentua

import (
	"regexp"
	"strings"
)

var iphoneModels = map[string]string{
	"iPhone14,4": "iPhone 13 mini",
	"iPhone14,5": "iPhone 13",
	"iPhone14,2": "iPhone 13 Pro",
	"iPhone14,3": "iPhone 13 Pro Max",
	"iPhone14,6": "iPhone SE",
	"iPhone14,7": "iPhone 14",
	"iPhone14,8": "iPhone 14 Plus",
	"iPhone15,2": "iPhone 14 Pro",
	"iPhone15,3": "iPhone 14 Pro Max",
	"iPhone15,4": "iPhone 15",
	"iPhone15,5": "iPhone 15 Plus",
	"iPhone16,1": "iPhone 15 Pro",
	"iPhone16,2": "iPhone 15 Pro Max",
	"iPhone17,3": "iPhone 16",
	"iPhone17,4": "iPhone 16 Plus",
	"iPhone17,1": "iPhone 16 Pro",
	"iPhone17,2": "iPhone 16 Pro Max",
	"iPhone17,5": "iPhone 16e",
	"iPhone18,3": "iPhone 17",
	"iPhone18,1": "iPhone 17 Pro",
	"iPhone18,2": "iPhone 17 Pro Max",
	"iPhone18,4": "iPhone Air",
}

var (
	roveAppRe = regexp.MustCompile(`\bRoveApp/(\S+) \(([\w,]+); ([0-9a-f]{8,})(?:; ([\d.]+))?\)`)
	iosRe     = regexp.MustCompile(`\b(iPhone|iPad)\b.*? OS (\d+)_(\d+)`)
	androidRe = regexp.MustCompile(`Android (\d+(?:\.\d+)?)`)
)

var systemRes = []struct {
	re           *regexp.Regexp
	name, device string
}{
	{regexp.MustCompile(`(?:iPhone|CPU) OS ([\d_]+)`), "iOS", "iPhone"},
	{regexp.MustCompile(`Android ([\d.]+)`), "Android", "Android"},
	{regexp.MustCompile(`Mac OS X ([\d_.]+)`), "macOS", "Mac"},
	{regexp.MustCompile(`Windows NT ([\d.]+)`), "Windows", "Windows PC"},
	{regexp.MustCompile(`(Linux)`), "Linux", "Linux"},
}

type RoveApp struct {
	Build    string
	Model    string
	DeviceID string
	OS       string
}

func RoveAppOf(userAgent string) *RoveApp {
	m := roveAppRe.FindStringSubmatch(userAgent)
	if m == nil {
		return nil
	}
	return &RoveApp{Build: m[1], Model: m[2], DeviceID: m[3], OS: m[4]}
}

// PhoneLabel is rove-web's phoneLabel, "" for what is not a phone.
func PhoneLabel(userAgent string) string {
	if userAgent == "" {
		return ""
	}
	app := RoveAppOf(userAgent)
	if m := iosRe.FindStringSubmatch(userAgent); m != nil {
		model := m[1]
		if app != nil && app.Model != "" {
			model = app.Model
			if named, ok := iphoneModels[app.Model]; ok {
				model = named
			}
		}
		osName := "iOS"
		if m[1] == "iPad" {
			osName = "iPadOS"
		}
		version := m[2] + "." + m[3]
		if app != nil && app.OS != "" {
			version = app.OS
		}
		label := model + " · " + osName + " " + version
		if app != nil {
			label += " · Rove app"
		}
		return label
	}
	if m := androidRe.FindStringSubmatch(userAgent); m != nil {
		return "Android " + m[1]
	}
	return ""
}

var browserRes = []struct {
	re   *regexp.Regexp
	name string
}{
	{regexp.MustCompile(`RoveDesktop/([\d.]+)`), "Rove Desktop"},
	{regexp.MustCompile(`Electron/([\d.]+)`), "Rove Desktop"},
	{regexp.MustCompile(`Edg/([\d.]+)`), "Edge"},
	{regexp.MustCompile(`Firefox/([\d.]+)`), "Firefox"},
	{regexp.MustCompile(`Chrome/([\d.]+)`), "Chrome"},
	{regexp.MustCompile(`Version/([\d.]+).*Safari`), "Safari"},
}

// Describe is rove-bridge's describeAgent: the device, the app it runs and the
// system, "Unknown" where the user agent does not say.
func Describe(userAgent string) (device, appName, system string) {
	if app := RoveAppOf(userAgent); app != nil {
		system = "iOS"
		if app.OS != "" {
			system += " " + app.OS
		}
		return app.Model, "Rove " + app.Build, system
	}
	device, appName, system = "Unknown device", "Unknown", "Unknown"
	for _, os := range systemRes {
		m := os.re.FindStringSubmatch(userAgent)
		if m == nil {
			continue
		}
		device, system = os.device, os.name
		if os.name == "iOS" && strings.Contains(userAgent, "iPad") {
			device = "iPad"
		}
		if os.name == "iOS" || os.name == "Android" {
			system += " " + strings.ReplaceAll(m[1], "_", ".")
		}
		break
	}
	for _, browser := range browserRes {
		if m := browser.re.FindStringSubmatch(userAgent); m != nil {
			appName = browser.name + " " + strings.Split(m[1], ".")[0]
			break
		}
	}
	return device, appName, system
}
