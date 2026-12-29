import AVFoundation
import UIKit
import WebKit

/// The scripts the shell adds to a page (`Shell/Page/*.js`).
enum PageScript: String {
    /// On a plain LAN `http://` address: the clipboard, microphone and audio worklets WebKit leaves out there. The
    /// worklet runs on the page's thread behind a ScriptProcessorNode.
    case lan
    /// On a relay page: answers rove-web's `local-proxy-client.ts` in place of the service worker WKWebView lacks,
    /// reports each `/__port/` iframe, and carries `PortFrames`' requests as `sw.js` would (redirects, 502 on failure).
    /// Its element picker gets a stand-in for what was tapped.
    case relayPorts = "relay-ports"
    /// On a relay page: gives rove-web's player (`media.tsx`) the frame its service worker would have, points the
    /// recording in it at `MediaFeed`, and reads the parts that asks for. Needs `RelayShell`'s page policy.
    case media
    /// Remembers what each `blob:` address of the page holds; its content policy keeps `fetch` from reading them.
    case blobs
    /// Tells `HeldPicture` which picture a touch landed on.
    case pictures
    /// Follows the iframes a native view is drawn over: where each one is, and whether anything covers it.
    case frames
    /// Hands each PDF the page shows in an iframe to `PdfFrames`. Touches at the left edge then fall to the iframe's
    /// parent, and its sideways overflow is cut because the page's swipe back never starts inside something that
    /// scrolls sideways (the "Open" link's touch area sticks out 6px).
    case pdf
    /// The body of a function: scrolls what is in the middle of the page back to its top.
    case toTop = "to-top"
    /// Inside a localhost page: takes the bridge shim's socket requests to `window.parent`, sends the page's own
    /// address spelled out (`http://localhost:5173/api`) to its own origin, and names the element tapped in pick mode.
    case portFrame = "port-frame"

    var source: String {
        Bundle.main.url(forResource: rawValue, withExtension: "js").flatMap { try? String(contentsOf: $0, encoding: .utf8) } ?? ""
    }

    func script(_ time: WKUserScriptInjectionTime) -> WKUserScript {
        WKUserScript(source: source, injectionTime: time, forMainFrameOnly: true)
    }
}

/// What a page on a plain `http://` address asks the shell for (`lan.js`): the microphone, and an image to paste.
@MainActor
final class PageAbilities: NSObject, WKScriptMessageHandlerWithReply {
    private let mic = PageMic()

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) async -> (Any?, String?) {
        // Only the page itself: the browser panel's frames are other people's sites.
        guard message.frameInfo.isMainFrame, let ask = message.body as? String else { return (nil, "not allowed") }
        switch ask {
        case "paste": return (Self.pasted(), nil)
        case "mic":
            weak var web = message.webView
            return (await mic.start { rate, pcm in
                web?.callAsyncJavaScript("window.__roveMic?.(rate, data)", arguments: ["rate": rate, "data": pcm.base64EncodedString()],
                                         in: nil, in: .page, completionHandler: nil)
            }, nil)
        case "micOff": mic.stop(); return (nil, nil)
        default: return (nil, "unknown ability")
        }
    }

    /// The page is going away, and a take with it.
    func stop() { mic.stop() }

    /// The image or PDF on the iOS clipboard as its own bytes; a picture in any other format as PNG.
    static func pasted(from board: UIPasteboard = .general) -> [String: String]? {
        for (uti, mime) in [("public.png", "image/png"), ("public.jpeg", "image/jpeg"), ("com.adobe.pdf", "application/pdf")] {
            if let data = board.data(forPasteboardType: uti) { return ["type": mime, "data": data.base64EncodedString()] }
        }
        return board.image?.pngData().map { ["type": "image/png", "data": $0.base64EncodedString()] }
    }
}

/// The microphone as 16-bit mono at the hardware's own rate, in short blocks while it runs.
@MainActor
final class PageMic {
    private let engine = AVAudioEngine()
    private var running = false

    /// What went wrong, or nil once it records.
    func start(_ push: @escaping @MainActor (Double, Data) -> Void) async -> String? {
        stop()
        guard await AVAudioApplication.requestRecordPermission() else {
            return String(localized: "Rove can't use the microphone. Allow it in Settings.")
        }
        let session = AVAudioSession.sharedInstance()
        do {
            // Mixed: the page's own (silent) audio graph runs beside this and must not end it.
            try session.setCategory(.playAndRecord, mode: .default, options: [.mixWithOthers, .defaultToSpeaker, .allowBluetoothHFP])
            try session.setPreferredIOBufferDuration(0.02)
            try session.setActive(true)
            let input = engine.inputNode
            let format = input.outputFormat(forBus: 0)
            guard format.sampleRate > 0, format.channelCount > 0 else { return String(localized: "No microphone is available.") }
            input.installTap(onBus: 0, bufferSize: 1024, format: format, block: Self.tap(push))
            running = true
            engine.prepare()
            try engine.start()
            return nil
        } catch {
            stop()
            return error.localizedDescription
        }
    }

    func stop() {
        guard running else { return }
        running = false
        engine.inputNode.removeTap(onBus: 0)
        engine.stop()
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// Called on the audio thread, so built outside the main actor.
    private nonisolated static func tap(_ push: @escaping @MainActor (Double, Data) -> Void) -> AVAudioNodeTapBlock {
        { buffer, _ in
            guard let samples = buffer.floatChannelData?[0] else { return }
            let pcm = pcm16(UnsafeBufferPointer(start: samples, count: Int(buffer.frameLength)))
            let rate = buffer.format.sampleRate
            Task { @MainActor in push(rate, pcm) }
        }
    }

    nonisolated static func pcm16(_ samples: some Sequence<Float>) -> Data {
        samples.map { Int16(max(-1, min(1, $0)) * 32767).littleEndian }.withUnsafeBytes { Data($0) }
    }
}
