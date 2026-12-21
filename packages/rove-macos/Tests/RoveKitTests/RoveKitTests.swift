import XCTest
@testable import RoveKit

final class RoveKitTests: XCTestCase {
    private func session(_ id: String, repo: String = "/w/app", at day: Int = 1, _ more: JSON = [:]) -> Session {
        let base: JSON = ["id": id, "title": "Task \(id)", "repo": repo, "branch": "b-\(id)", "kind": "task",
                          "createdAt": String(format: "2026-01-%02dT00:00:00.000Z", day)]
        return Session(base.merging(more) { $1 })!
    }

    func testLinesSurviveAnySplit() {
        let wire = Data("{\"a\":\"你好\"}\n{\"b\":2}\n{\"c\"".utf8)
        for size in 1 ... wire.count {
            var buffer = LineBuffer()
            var out: [JSON] = []
            for start in stride(from: 0, to: wire.count, by: size) {
                out += buffer.append(wire[start ..< min(start + size, wire.count)])
            }
            out += buffer.append(Data(":3}\n".utf8))
            XCTAssertEqual(out.count, 3, "chunk size \(size)")
            XCTAssertEqual(out.first?["a"] as? String, "你好")
            XCTAssertEqual(out.last?["c"] as? Int, 3)
        }
    }

    func testSocketPathRules() {
        XCTAssertEqual(RuntimePaths(env: ["ROVE_HOME_DIR": "/tmp/x"], home: "/nobody").socket(.pty), "/tmp/x/.rove/pty.sock")
        XCTAssertEqual(RuntimePaths(env: ["ROVE_HOME_DIR": "/tmp/x", "ROVE_DAEMON_SOCKET_PATH": "/s"], home: "/nobody").socket(.daemon), "/s")
        XCTAssertEqual(RuntimePaths(env: [:], home: "/nobody").socket(.daemon), "/nobody/.rove/daemon.sock")
        // printf %s /long | shasum → the same eight digits paths.ts takes.
        XCTAssertEqual(RuntimePaths.fit(String(repeating: "x", count: 101), home: "/long", .daemon, tmp: "/t/"), "/t/rove-cd3d9e54-daemon.sock")
    }

    func testDeltaNeedsTheNextNumberAndEveryRow() {
        let rows = [session("a"), session("b")]
        let new: JSON = ["id": "c", "title": "C", "repo": "/w/app", "kind": "task"]
        let added = DaemonStore.apply(["seq": 5, "upsert": [new], "remove": ["a"], "order": ["c", "b"]], to: rows, after: 4)
        XCTAssertEqual(added?.map(\.id), ["c", "b"])
        XCTAssertNil(DaemonStore.apply(["seq": 6, "upsert": [], "remove": []], to: rows, after: 4), "a push was missed")
        XCTAssertNil(DaemonStore.apply(["seq": 5, "upsert": [new], "remove": []], to: rows, after: 4), "a new row with no place")
        XCTAssertNil(DaemonStore.apply(["seq": 5, "upsert": [], "remove": [], "order": ["a", "z"]], to: rows, after: 4), "an unknown row")
    }

    func testListGroupsSortsAndNests() {
        let list = SessionList.build([
            session("old", at: 1), session("new", at: 9), session("pin", at: 2, ["pinned": true]),
            session("kid", at: 3, ["parentTaskId": "old"]), session("other", repo: "/v/app", at: 5),
            session("loose", at: 4, ["kind": "dir", "noProject": true]), session("gone", ["archived": true]),
        ])
        XCTAssertEqual(list.map(\.name), [.ungrouped, .folder("w/app"), .folder("v/app")])
        XCTAssertEqual(list[1].roots.map(\.session.id), ["pin", "new", "old"])
        XCTAssertEqual(list[1].roots[2].children.map(\.session.id), ["kid"])
    }

    func testSearchKeepsTheParentOfAHit() {
        let rows = [session("p"), session("q"), session("k", ["parentTaskId": "p", "title": "导出 CSV 乱码"])]
        XCTAssertEqual(SessionList.build(rows, query: "csv").flatMap { $0.roots.flatMap(\.flattened) }.map(\.id), ["p", "k"])
        XCTAssertTrue(SessionList.build(rows, query: "zzz").isEmpty)
    }

    func testParentLoopStillShowsBoth() {
        let rows = [session("a", ["parentTaskId": "b"]), session("b", ["parentTaskId": "a"])]
        XCTAssertEqual(SessionList.build(rows).flatMap(\.roots).count, 2)
    }

    func testNextNeedingPersonWraps() {
        var rows = [session("a", at: 3), session("b", at: 2), session("c", at: 1)]
        rows[0].status = RowStatus(kind: .needsInput)
        rows[2].status = RowStatus(kind: .attention, reason: "rate_limited", autoResumes: true)
        let list = SessionList.build(rows)
        XCTAssertEqual(SessionList.nextNeedingPerson(list, after: "b")?.id, "a", "a paused session resumes by itself")
        XCTAssertNil(SessionList.nextNeedingPerson(list, after: "a"))
    }

    func testAlertOnlyOnAChangeThatNeedsSomeone() {
        var before = [session("a"), session("b"), session("c")]
        before[1].status = RowStatus(kind: .needsInput)
        var after = before
        after[0].status = RowStatus(kind: .unseen)
        after[2].status = RowStatus(kind: .running)
        XCTAssertEqual(Alerts.between(before, after).map(\.id), ["a"])
        XCTAssertTrue(Alerts.between([], after).isEmpty, "the first list is old news")
    }

    func testRepliesTheHostGivesAreNotTyped() {
        XCTAssertEqual(PtyLink.withoutHostReplies("\u{1b}[?997;1n\u{1b}[?62;22c\u{1b}]11;rgb:14/14/13\u{1b}\\ls\r"), "ls\r")
        XCTAssertEqual(PtyLink.withoutHostReplies("\u{1b}[A\u{1b}[200~你好\u{1b}[201~"), "\u{1b}[A\u{1b}[200~你好\u{1b}[201~")
    }

    func testSizeReportsFollowTheLastModeSwitch() {
        func wants(_ replay: String) -> Bool { PtyLink.wantsSizeReports(Data(replay.utf8)) }
        XCTAssertTrue(wants("\u{1b}[?1049h\u{1b}[?25;2048h text \u{1b}[?25l"))
        XCTAssertFalse(wants("\u{1b}[?2048h vim \u{1b}[?2048l$ "), "the program left")
        XCTAssertFalse(wants("\u{1b}[?2048$p\u{1b}[?12048h"), "asking is not switching on")
    }

    func testScreenTextCountsLikeAccessibility() {
        let screen = ScreenText(rows: "你好 👋   \n\n$ ls  \n   \n")
        XCTAssertEqual(screen.text, "你好 👋\n\n$ ls")
        XCTAssertEqual((0 ... 2).map { screen.substring(screen.range(ofLine: $0)) }, ["你好 👋\n", "\n", "$ ls"])
        XCTAssertEqual([0, 5, 6, 7, 10].map(screen.line), [0, 0, 1, 2, 2], "👋 is two units")
        XCTAssertEqual(screen.range(ofLine: 9).location, NSNotFound)
        XCTAssertNil(screen.substring(NSRange(location: 8, length: 99)))
        XCTAssertEqual(ScreenText(rows: "").line(at: 0), 0)
    }

    func testLabels() {
        func label(_ title: String, _ kind: String, _ branch: String, child: Bool = false) -> String {
            Session.label(title: title, kind: kind, repo: "/Users/x/app", branch: branch, path: "/Users/x/app", child: child, home: "/Users/x")
        }
        XCTAssertEqual(label("Fix it", "task", "fix"), "Fix it")
        XCTAssertEqual(label("app", "dir", "main"), "main")
        XCTAssertEqual(label("app-3f9k", "dir", ""), "~/app")
        XCTAssertEqual(label("Notes", "dir", "main"), "Notes")
    }

    func testBothLanguagesHaveTheSameWords() throws {
        let root = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../Resources")
        func table(_ name: String) throws -> [String: String] {
            let url = root.appendingPathComponent("\(name).lproj/Localizable.strings")
            return try XCTUnwrap(NSDictionary(contentsOf: url) as? [String: String])
        }
        let (en, zh) = (try table("en"), try table("zh-Hans"))
        XCTAssertEqual(Set(en.keys), Set(zh.keys))
        for (key, text) in en {
            XCTAssertEqual(text.components(separatedBy: "%@").count, zh[key]?.components(separatedBy: "%@").count, key)
        }
        // Every key the code asks for exists.
        let sources = root.appendingPathComponent("../Sources")
        let files = try XCTUnwrap(FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil))
        for case let file as URL in files where file.pathExtension == "swift" {
            let code = try String(contentsOf: file, encoding: .utf8)
            for match in code.matches(of: #/\bL\("([^"\\]+)"/#) { XCTAssertNotNil(en[String(match.1)], "\(match.1) in \(file.lastPathComponent)") }
        }
        for kind in ["needs-input", "unseen", "running", "busy", "attention"] {
            for reason in [nil, "deleting", "rate_limited", "dead", "restored"] as [String?] {
                let word = RowStatus(kind: .init(rawValue: kind)!, reason: reason).word
                XCTAssertNotNil(word.flatMap { en[$0] }, "\(kind) \(reason ?? "")")
            }
        }
    }
}
