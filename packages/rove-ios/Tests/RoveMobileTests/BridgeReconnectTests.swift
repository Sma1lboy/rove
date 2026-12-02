import XCTest
@testable import RoveMobile

@MainActor
private final class Flag { var done = false }

@MainActor
final class BridgeReconnectTests: XCTestCase {
    func testTaskCreationWaitsWhileReconnectingAndFailsOnDisconnect() async throws {
        let client = BridgeClient()
        client.connect(Pairing(endpoint: URL(string: "ws://127.0.0.1:1/")!, token: "t"))
        while true {
            if case .reconnecting = client.state { break }
            try await Task.sleep(for: .milliseconds(20))
        }
        do {
            _ = try await client.request("tasks.list")
            XCTFail("a read should fail while reconnecting")
        } catch let e as BridgeError { XCTAssertEqual(e.code, "NOT_CONNECTED") }

        let flag = Flag()
        let spawn = Task {
            defer { flag.done = true }
            return try await client.request("task.spawn")
        }
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertFalse(flag.done)
        client.disconnect()
        do {
            _ = try await spawn.value
            XCTFail("a queued task creation should fail on disconnect")
        } catch let e as BridgeError { XCTAssertEqual(e.code, "NOT_CONNECTED") }
    }
}
