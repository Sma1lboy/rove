import WebKit

/// A recording on the computer, played while it loads through the relay. rove-web streams it with a service worker,
/// which WKWebView lacks; here its player asks for `rove-media://app/<grant>` and `media.js` answers through the page's
/// own encrypted tunnel, in blocks it keeps: a video's index alone is dozens of requests for a few bytes each.
@MainActor
final class MediaFeed: NSObject, WKURLSchemeHandler, WKScriptMessageHandler {
    static let scheme = "rove-media"
    private var tasks: [Int: WKURLSchemeTask] = [:]
    private var last = 0

    func webView(_ web: WKWebView, start task: WKURLSchemeTask) {
        guard let url = task.request.url?.absoluteString, let (from, to) = Self.range(task.request.value(forHTTPHeaderField: "Range")) else {
            return task.didFailWithError(URLError(.badURL))
        }
        last += 1
        let job = last
        tasks[job] = task
        web.callAsyncJavaScript("window.__roveMedia.open(job, url, from, to)", arguments: ["job": job, "url": url, "from": from, "to": to],
                                in: nil, in: .page) { [weak self] result in
            if case .failure(let error) = result { self?.tasks.removeValue(forKey: job)?.didFailWithError(error) }
        }
    }

    func webView(_ web: WKWebView, stop task: WKURLSchemeTask) {
        // A stopped task must never hear from us again: WebKit throws.
        guard let job = tasks.first(where: { $0.value === task })?.key else { return }
        tasks[job] = nil
        web.callAsyncJavaScript("window.__roveMedia?.abort(job)", arguments: ["job": job], in: nil, in: .page, completionHandler: nil)
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let say = message.body as? [String: Any], let job = say["job"] as? Int,
              let task = tasks[job] else { return }
        if task.hear(say) { tasks[job] = nil }
    }

    /// The first and last byte asked for; without an end, a last byte past any file's.
    static func range(_ header: String?) -> (Int, Int)? {
        guard let header else { return (0, Self.end) }
        guard let asked = header.wholeMatch(of: /bytes=(\d+)-(\d+|\*)?/), let from = Int(asked.1) else { return nil }
        return (from, asked.2.flatMap { Int($0) } ?? Self.end)
    }

    /// Whole in a JavaScript number.
    private static let end = 1 << 52
}

extension WKURLSchemeTask {
    /// Passes on what the page said of its answer; true once there is no more to come.
    func hear(_ say: [String: Any], without dropped: Set<String> = []) -> Bool {
        if let status = say["status"] as? Int, let url = request.url {
            let headers = (say["headers"] as? [String: String] ?? [:]).filter { !dropped.contains($0.key) }
            if let head = HTTPURLResponse(url: url, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) { didReceive(head) }
            return false
        }
        if let chunk = say["chunk"] as? String {
            if let data = Data(base64Encoded: chunk) { didReceive(data) }
            return false
        }
        if let error = say["error"] as? String {
            didFailWithError(NSError(domain: "run.rove.page", code: 1, userInfo: [NSLocalizedDescriptionKey: error]))
        } else {
            didFinish()
        }
        return true
    }
}
