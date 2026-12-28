import XCTest
@testable import RoveMobile

/// Every link the bridge prints (`auth.ts`: `webUrl`, `relayLink`, `pairingUrl`) opens the right rove-web page.
final class ShellLinkTests: XCTestCase {
    let token = "abcDEF123_-abcDEF123_-abcDEF123_-abcDEF123_-"

    private func page(_ link: String) throws -> String { try ShellLink.parse(link).url.absoluteString }

    func testWebLinksLoadAsIs() throws {
        XCTAssertEqual(try page("http://127.0.0.1:7878/#token=\(token)"), "http://127.0.0.1:7878/#token=\(token)")
        XCTAssertEqual(try page("https://rove.example.com/#token=\(token)"), "https://rove.example.com/#token=\(token)")
        XCTAssertEqual(try page("http://[fd7a:115c::1]:7878/#token=\(token)"), "http://[fd7a:115c::1]:7878/#token=\(token)")
        // An `open`-mode or password-mode bare address: the page signs in on its own.
        XCTAssertEqual(try page("  http://mac.local:7878/\n"), "http://mac.local:7878/")
    }

    func testRelayLinkKeepsCodeAndToken() throws {
        let link = "https://relay.example.workers.dev/#code=CODE_1-x&token=\(token)"
        XCTAssertEqual(try page(link), link)
    }

    func testSocketPairLinksBecomeThePageOnTheSameHost() throws {
        XCTAssertEqual(try page("ws://192.168.1.5:7878/?token=\(token)"), "http://192.168.1.5:7878/#token=\(token)")
        XCTAssertEqual(try page("ws://100.64.0.1:7878/?token=\(token)&preset=tailscale"), "http://100.64.0.1:7878/#token=\(token)")
        XCTAssertEqual(try page("wss://mac.tail1234.ts.net/?preset=tailscale&token=\(token)"), "https://mac.tail1234.ts.net/#token=\(token)")
        XCTAssertEqual(try page("wss://rove.example.com/?token=\(token)&preset=cf"), "https://rove.example.com/#token=\(token)")
    }

    func testRoveDeepLinkWrapsAnyShape() throws {
        func wrap(_ s: String) -> String { "rove://pair?url=\(s.addingPercentEncoding(withAllowedCharacters: .alphanumerics)!)" }
        XCTAssertEqual(try page(wrap("ws://h:1/?token=\(token)")), "http://h:1/#token=\(token)")
        XCTAssertEqual(try page(wrap("https://r.dev/#code=c&token=\(token)")), "https://r.dev/#code=c&token=\(token)")
    }

    /// Shared links carry their own credential; a space's address only names its computer.
    func testLinksToRoveItself() throws {
        func kind(_ link: String) throws -> HomeLink? { HomeLink(try XCTUnwrap(URL(string: link))) }
        XCTAssertEqual(try kind("https://r.dev/#code=c&relay=https%3A%2F%2Fr.dev&token=guest-x"), .shared)
        XCTAssertEqual(try kind("http://192.168.1.5:7878/#token=part-x"), .shared)
        XCTAssertEqual(try kind("https://r.dev/?space=notes&on=ab12"), .space(on: "ab12"))
        XCTAssertNil(try kind("https://r.dev/?space=notes"))
        XCTAssertNil(try kind("https://r.dev/#section"))
        // `idOf("CODE_1-x")` in rove-web's linked-computer.ts.
        XCTAssertEqual(try ShellLink.parse("https://r.dev/#code=CODE_1-x&token=\(token)").linkId, "bea144d4e6e6")
        XCTAssertEqual(try ShellLink.parse("https://r.dev/#code=c&token=t").url.with(query: "space=a%20b").absoluteString,
                       "https://r.dev/?space=a%20b#code=c&token=t")
    }

    func testOneEntryPerOrigin() throws {
        let a = try ShellLink.parse("ws://h:1/?token=\(token)")
        let b = try ShellLink.parse("http://h:1/#token=other")
        XCTAssertEqual(a.id, b.id)
        XCTAssertNotEqual(a.id, try ShellLink.parse("http://h:2/").id)
        XCTAssertEqual(a.display, "h:1")
    }

    func testComputersBehindOneRelayAreSeparateEntries() throws {
        let home = try ShellLink.parse("https://relay.example/#code=aaa&token=t1")
        let work = try ShellLink.parse("https://relay.example/#code=bbb&token=t2")
        XCTAssertNotEqual(home.id, work.id)
        // A rotated token for the same computer still replaces its entry.
        XCTAssertEqual(home.id, try ShellLink.parse("https://relay.example/#code=aaa&token=t3").id)
    }

    func testANamedComputerShowsItsName() throws {
        var c = try ShellLink.parse("https://relay.example/#code=aaa&token=t1")
        c.name = "studio-mac"
        XCTAssertEqual(c.display, "studio-mac")
    }

    func testRejections() {
        func code(_ s: String) -> PairingError? {
            do { _ = try ShellLink.parse(s); return nil } catch { return error as? PairingError }
        }
        XCTAssertEqual(code("   "), .empty)
        XCTAssertEqual(code("ws://h:1/"), .missingToken)
        XCTAssertEqual(code("ws://h:1/?token=\(token)&preset=bogus"), .unknownPreset)
        XCTAssertEqual(code("ftp://h/"), .unsupportedScheme)
        XCTAssertEqual(code("http:///#token=x"), .invalidURL)
        XCTAssertEqual(code("rove://other?url=x"), .invalidURL)
        XCTAssertEqual(code("rove://pair?url=rove%3A%2F%2Fpair"), .invalidURL)
    }

    /// A computer approved by its code comes back from the loader page as the relay link the shell keeps.
    func testAnApprovedCodeBecomesTheRelayLink() throws {
        let found = try XCTUnwrap(PairCode.paired(["server": "https://relay.example", "code": "c0de_1", "token": token, "name": "studio-mac"]))
        XCTAssertEqual(found.link, "https://relay.example/#code=c0de_1&relay=https://relay.example&token=\(token)")
        XCTAssertEqual(found.name, "studio-mac")
        let computer = try ShellLink.parse(found.link)
        XCTAssertEqual(computer.relayCode, "c0de_1")
        XCTAssertTrue(RelayShell.opens(computer.url))
        XCTAssertNil(PairCode.paired(["server": "https://relay.example", "code": "c", "token": "", "name": ""]))
        XCTAssertNil(PairCode.paired(["server": "javascript:1", "code": "c", "token": "t"]))
        XCTAssertNil(try XCTUnwrap(PairCode.paired(["server": "https://r.dev", "code": "c", "token": "t", "name": ""])).name)
    }

    func testCodesAreAskedOfTheOpenComputersRelay() throws {
        XCTAssertEqual(PairCode.relay(for: nil), PairCode.hostedRelay)
        XCTAssertEqual(PairCode.relay(for: try ShellLink.parse("http://192.168.1.5:7878/#token=t")), PairCode.hostedRelay)
        XCTAssertEqual(PairCode.relay(for: try ShellLink.parse("https://relay.example/#code=aaa&token=t1")).absoluteString,
                       "https://relay.example")
    }

    /// The code sheet is the loader page the app carries: it must still have the form and the storage keys.
    func testTheCarriedLoaderStillHasTheCodeForm() throws {
        let html = try XCTUnwrap(RelayShell.html, "DemoWeb/relay-shell.html is not in the app: run scripts/build-demo-web.sh")
        for piece in PairCode.pageContract { XCTAssertTrue(html.contains(piece), piece) }
    }
}
