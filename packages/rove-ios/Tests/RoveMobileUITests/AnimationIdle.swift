import ObjectiveC
import XCTest

/// Loaded before any test (NSPrincipalClass in project.yml).
final class UITestPrincipal: NSObject {
    override init() {
        super.init()
        AnimationIdle.install()
    }
}

/// Before every action XCUI waits for the app to go idle, animations included, for up to 60 s. On the hosted
/// simulator a landscape keyboard transition can lose an animation's completion: from then on the app sits idle
/// (spindump: no CPU, the animation thread asleep) while XCUI waits the full 60 s before every action, and a long
/// test runs past its allowance. Once a wait has taken that long, later waits for that launch skip the animation
/// part and keep the run-loop part. Private XCUIAutomation API: when the method is gone, nothing changes.
enum AnimationIdle {
    private static let selector = NSSelectorFromString("waitForQuiescenceIncludingAnimationsIdle:usingActivity:isPreEvent:")
    /// Launches (XCUIApplicationProcess objects) whose animation tracking leaked.
    nonisolated(unsafe) private static let leaked = NSHashTable<AnyObject>.weakObjects()
    nonisolated(unsafe) private static var installed = false

    static func install() {
        guard !installed, let cls = NSClassFromString("XCUIApplicationProcess"),
              let method = class_getInstanceMethod(cls, selector),
              // (BOOL, BOOL, BOOL) -> void in Xcode 26; any other shape is left alone.
              String(cString: method_getTypeEncoding(method)!).hasPrefix("v28@0:8B16B20B24") else { return }
        installed = true
        typealias Wait = @convention(c) (AnyObject, Selector, Bool, Bool, Bool) -> Void
        let original = unsafeBitCast(method_getImplementation(method), to: Wait.self)
        let sel = selector
        let block: @convention(block) (AnyObject, Bool, Bool, Bool) -> Void = { process, animations, activity, preEvent in
            let wanted = animations && !leaked.contains(process)
            let started = Date()
            original(process, sel, wanted, activity, preEvent)
            if wanted, Date().timeIntervalSince(started) >= 55 {
                leaked.add(process)
                print("AnimationIdle: animations never went idle for this launch; later actions wait for the run loop only")
            }
        }
        method_setImplementation(method, imp_implementationWithBlock(block))
    }
}
