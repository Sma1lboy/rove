//go:build darwin && !ios

package theme

import (
	"runtime"

	"github.com/ebitengine/purego/objc"
)

// DisableFontSmoothing turns Core Text's font smoothing off for this process
// only, matching rove-web's -webkit-font-smoothing: antialiased. MyGo reads
// AppleFontSmoothing from NSUserDefaults when its text engine starts, so call
// this first in main before any text is laid out.
//
// It sets AppleFontSmoothing=0 in the volatile NSArgumentDomain of this
// process's standardUserDefaults: nothing is written to disk and no other
// app sees it. Existing launch arguments are kept.
func DisableFontSmoothing() {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	if poolClass := objc.GetClass("NSAutoreleasePool"); poolClass != 0 {
		pool := objc.ID(poolClass).Send(objc.RegisterName("alloc")).Send(objc.RegisterName("init"))
		if pool != 0 {
			defer pool.Send(objc.RegisterName("drain"))
		}
	}
	defaultsClass := objc.GetClass("NSUserDefaults")
	if defaultsClass == 0 {
		return
	}
	defaults := objc.ID(defaultsClass).Send(objc.RegisterName("standardUserDefaults"))
	if defaults == 0 {
		return
	}
	stringClass := objc.ID(objc.GetClass("NSString"))
	numberClass := objc.ID(objc.GetClass("NSNumber"))
	if stringClass == 0 || numberClass == 0 {
		return
	}
	key := stringClass.Send(objc.RegisterName("stringWithUTF8String:"), "AppleFontSmoothing")
	value := numberClass.Send(objc.RegisterName("numberWithLongLong:"), int64(0))
	domain := stringClass.Send(objc.RegisterName("stringWithUTF8String:"), "NSArgumentDomain")

	existing := defaults.Send(objc.RegisterName("volatileDomainForName:"), domain)
	var dict objc.ID
	if existing != 0 {
		dict = existing.Send(objc.RegisterName("mutableCopy"))
	} else {
		dict = objc.ID(objc.GetClass("NSMutableDictionary")).Send(objc.RegisterName("dictionary"))
	}
	if dict == 0 {
		return
	}
	dict.Send(objc.RegisterName("setObject:forKey:"), value, key)
	defaults.Send(objc.RegisterName("setVolatileDomain:forName:"), dict, domain)
}
