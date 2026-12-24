import PDFKit
import QuickLook
import WebKit

/// Draws a PDF over the iframe the page gives it (`artifact-view.tsx`), which WKWebView leaves blank. `pdf.js` hands
/// over the file and says where the iframe is; "Open" shows the same file in the system's reader.
@MainActor
final class PdfFrames: NSObject, WKScriptMessageHandler {
    private weak var page: WKWebView?
    private var frames: [Int: PdfFrame] = [:]
    private var reading: PdfReading?

    func reset() {
        frames.values.forEach { $0.view.removeFromSuperview() }
        frames = [:]
    }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame, let say = message.body as? [String: Any], let id = say["frame"] as? Int else { return }
        page = message.webView
        if say["gone"] as? Bool == true { frames.removeValue(forKey: id)?.view.removeFromSuperview(); return }
        let frame = frames[id] ?? PdfFrame()
        frames[id] = frame
        if let url = say["url"] as? String, let data = (say["data"] as? String).flatMap({ Data(base64Encoded: $0) }) {
            frame.show(data, url: url, path: say["name"] as? String ?? "")
        } else {
            place(id, frame, say)
        }
    }

    private func place(_ id: Int, _ frame: PdfFrame, _ say: [String: Any]) {
        guard let page else { return }
        let side = { (key: String) in (say[key] as? NSNumber)?.doubleValue ?? 0 }
        if frame.view.superview == nil { page.addSubview(frame.view) }
        frame.view.backgroundColor = page.underPageBackgroundColor
        frame.view.overrideUserInterfaceStyle = page.pageStyle
        frame.view.frame = CGRect(x: side("x"), y: side("y"), width: side("width"), height: side("height"))
        let shown = say["shown"] as? Bool == true
        // Under a sheet or menu of the page's, the iframe keeps a picture of what was there.
        if !shown, !frame.view.isHidden, frame.view.document != nil, let jpeg = frame.view.picture {
            page.callAsyncJavaScript("window.__rovePdf?.still(id, jpeg)", arguments: ["id": id, "jpeg": jpeg.base64EncodedString()],
                                     in: nil, in: .page) { _ in frame.view.isHidden = !frame.wanted }
        } else {
            frame.view.isHidden = !shown
        }
        frame.wanted = shown
    }

    /// The page's "Open" link, when it names a PDF that is on screen.
    func read(_ url: URL, from web: WKWebView) -> Bool {
        guard let frame = frames.values.first(where: { $0.url == url.absoluteString }), let data = frame.data,
              let reading = PdfReading(data, name: frame.name) else { return false }
        let reader = QLPreviewController()
        reader.dataSource = reading
        reader.delegate = reading
        self.reading = reading
        web.present(reader)
        return true
    }
}

@MainActor
final class PdfFrame {
    let view = PdfPageView()
    private(set) var url: String?
    private(set) var data: Data?
    private var path: String?
    var name: String {
        let last = ((path ?? "") as NSString).lastPathComponent
        return last.isEmpty ? "document.pdf" : last
    }
    var wanted = false

    func show(_ data: Data, url: String, path: String) {
        self.data = data
        self.url = url
        // A file that changed on disk comes back as a new one: stay on the page being read.
        let at = path == self.path ? view.currentPage.flatMap { view.document?.index(for: $0) } : nil
        self.path = path
        view.document = PDFDocument(data: data)
        view.broken.isHidden = view.document != nil
        // The page places this view; insets for the status bar on top of that leave the first page scrolled.
        view.firstScroller?.contentInsetAdjustmentBehavior = .never
        if let at, at > 0, let page = view.document?.page(at: at) { view.go(to: page) }
    }
}

final class PdfPageView: PDFView {
    let broken = UILabel()
    /// Left to the page, whose swipe back starts there.
    private static let edge: CGFloat = 24

    override init(frame: CGRect) {
        super.init(frame: frame)
        autoScales = true
        displayMode = .singlePageContinuous
        broken.text = String(localized: "This PDF can't be shown.")
        broken.textColor = Theme.mutedUI
        broken.font = .preferredFont(forTextStyle: .subheadline)
        broken.textAlignment = .center
        broken.isHidden = true
        broken.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        addSubview(broken)
    }

    @available(*, unavailable) required init?(coder: NSCoder) { fatalError() }

    override func point(inside point: CGPoint, with event: UIEvent?) -> Bool {
        point.x >= Self.edge && super.point(inside: point, with: event)
    }

    var picture: Data? {
        guard !bounds.isEmpty else { return nil }
        return UIGraphicsImageRenderer(bounds: bounds).jpegData(withCompressionQuality: 0.7) { _ in
            drawHierarchy(in: bounds, afterScreenUpdates: false)
        }
    }
}

/// One file in the system's reader, which only takes files; its copy goes when the reader closes.
@MainActor
final class PdfReading: NSObject, @preconcurrency QLPreviewControllerDataSource, @preconcurrency QLPreviewControllerDelegate {
    private let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
    let file: URL

    init?(_ data: Data, name: String) {
        file = folder.appendingPathComponent(name)
        super.init()
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try data.write(to: file)
        } catch { return nil }
    }

    func numberOfPreviewItems(in controller: QLPreviewController) -> Int { 1 }
    func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem { file as NSURL }
    func previewControllerDidDismiss(_ controller: QLPreviewController) { try? FileManager.default.removeItem(at: folder) }
}
