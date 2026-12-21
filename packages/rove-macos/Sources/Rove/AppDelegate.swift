import AppKit
import RoveKit
import UserNotifications

@MainActor
final class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    private let store = DaemonStore()
    private var main: MainWindow!
    private let setup = Welcome()
    /// A run from scripts/sandbox.sh: stays behind other windows and logs its notifications.
    private let quiet = ProcessInfo.processInfo.environment["ROVE_DEV"] == "1"

    /// A quiet run that shows real banners all the same, to check them.
    private let banners = ProcessInfo.processInfo.environment["ROVE_MACOS_BANNERS"] == "1"

    func applicationWillFinishLaunching(_ notification: Notification) {
        if !quiet || banners { UNUserNotificationCenter.current().delegate = self }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        main = MainWindow(store: store)
        NSApp.mainMenu = MainMenu.build(for: main)
        store.onPhase = { [weak self] in self?.main.refresh() }
        store.onChange = { [weak self] before in self?.changed(before) }
        store.onNotice = { [weak self] in self?.post(id: UUID().uuidString, $0.title, $0.body ?? "", session: $0.taskId) }
        setup.onInstalled = { [weak self] in self?.store.connect() }
        store.connect()
        if quiet {
            main.window?.orderBack(nil)
            if ProcessInfo.processInfo.environment["ROVE_MACOS_DARK"] == "1" { NSApp.appearance = NSAppearance(named: .darkAqua) }
        } else {
            main.showWindow(nil)
            NSApp.activate()
        }
    }

    func applicationShouldHandleReopen(_ app: NSApplication, hasVisibleWindows: Bool) -> Bool {
        if !hasVisibleWindows { main.showWindow(nil) }
        return true
    }

    func applicationSupportsSecureRestorableState(_ app: NSApplication) -> Bool { true }

    @objc func setProgram() { setup.choose() }

    private func changed(_ before: [Session]) {
        main.refresh()
        let waiting = store.sessions.filter { !$0.hidden && $0.status.needsPerson }.count
        NSApp.dockTile.badgeLabel = waiting > 0 ? String(waiting) : nil
        for session in Alerts.between(before, store.sessions) where !(NSApp.isActive && main.current == session.id) {
            // One per session: a newer state takes the older one's place.
            post(id: session.id, session.label, session.status.word.map { L($0) } ?? "", session: session.id)
        }
    }

    private func post(id: String, _ title: String, _ body: String, session: String?) {
        if quiet, !banners { return NSLog("notification: %@ | %@", title, body) }
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        if let session { content.userInfo = ["session": session] }
        let center = UNUserNotificationCenter.current()
        // macOS asks once, the first time there is something to say.
        center.requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            if granted { center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil)) }
        }
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification) async -> UNNotificationPresentationOptions {
        [.banner, .sound]
    }

    nonisolated func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse) async {
        guard let id = response.notification.request.content.userInfo["session"] as? String else { return }
        await MainActor.run {
            main.showWindow(nil)
            NSApp.activate()
            main.reveal(id)
        }
    }
}
