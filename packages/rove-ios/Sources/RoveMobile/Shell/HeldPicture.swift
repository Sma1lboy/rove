import Photos
import UIKit
import UniformTypeIdentifiers
import WebKit

/// The menu on a held picture. WebKit's own shares a picture the page made as its `blob:` address, which opens nowhere;
/// this one hands out the file. `pictures.js` says which picture a touch landed on, and reads it once an action asks.
@MainActor
final class HeldPicture: NSObject, WKScriptMessageHandler, UIContextMenuInteractionDelegate {
    private weak var web: WKWebView?
    private var spot: CGRect?
    private var radius: CGFloat = 0

    func attach(to web: WKWebView) {
        self.web = web
        web.addInteraction(UIContextMenuInteraction(delegate: self))
    }

    func reset() { spot = nil }

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        guard let say = message.body as? [String: Any] else { return spot = nil }
        let side = { (key: String) in (say[key] as? NSNumber)?.doubleValue ?? 0 }
        spot = CGRect(x: side("x"), y: side("y"), width: side("width"), height: side("height"))
        radius = side("radius")
    }

    func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configurationForMenuAtLocation location: CGPoint) -> UIContextMenuConfiguration? {
        guard let spot, spot.contains(location) else { return nil }
        return UIContextMenuConfiguration(actionProvider: { [weak self] _ in
            UIMenu(children: [
                UIAction(title: String(localized: "Share…"), image: UIImage(systemName: "square.and.arrow.up")) { _ in self?.with { $0.share($1) } },
                UIAction(title: String(localized: "Save to Photos"), image: UIImage(systemName: "square.and.arrow.down")) { _ in self?.with { $0.save($1) } },
                UIAction(title: String(localized: "Copy"), image: UIImage(systemName: "doc.on.doc")) { _ in
                    self?.with { UIPasteboard.general.setData($1.data, forPasteboardType: $1.type.identifier); _ = $0 }
                },
            ])
        })
    }

    func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
                                highlightPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? { preview }

    func contextMenuInteraction(_ interaction: UIContextMenuInteraction, configuration: UIContextMenuConfiguration,
                                dismissalPreviewForItemWithIdentifier identifier: any NSCopying) -> UITargetedPreview? { preview }

    /// The picture as it is on the page, lifted off it: without this the whole page lifts.
    private var preview: UITargetedPreview? {
        guard let web, let spot = spot?.intersection(web.bounds), !spot.isEmpty,
              let lifted = web.resizableSnapshotView(from: spot, afterScreenUpdates: false, withCapInsets: .zero) else { return nil }
        let look = UIPreviewParameters()
        look.visiblePath = UIBezierPath(roundedRect: lifted.bounds, cornerRadius: max(radius, 8))
        return UITargetedPreview(view: lifted, parameters: look, target: UIPreviewTarget(container: web, center: CGPoint(x: spot.midX, y: spot.midY)))
    }

    // MARK: actions

    private func with(_ act: @escaping (HeldPicture, PictureFile) -> Void) {
        guard let web else { return }
        Task {
            let found = try? await web.callAsyncJavaScript("return await window.__rovePicture()", arguments: [:], in: nil, contentWorld: .page)
            if let file = await PictureFile(found as? [String: Any] ?? [:]) { act(self, file) } else { fail(String(localized: "The picture could not be read.")) }
        }
    }

    private func share(_ file: PictureFile) {
        guard let web else { return }
        do {
            let folder = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let url = folder.appendingPathComponent(file.name)
            try file.data.write(to: url)
            web.share(url) { try? FileManager.default.removeItem(at: folder) }
        } catch { fail(error.localizedDescription) }
    }

    private func save(_ file: PictureFile) {
        Task {
            guard await PHPhotoLibrary.requestAuthorization(for: .addOnly) == .authorized else {
                return fail(String(localized: "Allow Rove to add photos in Settings, then save again."))
            }
            do {
                try await Self.add(file)
                UINotificationFeedbackGenerator().notificationOccurred(.success)
            } catch { fail(error.localizedDescription) }
        }
    }

    /// Off the main actor: Photos runs the change on its own queue.
    private nonisolated static func add(_ file: PictureFile) async throws {
        try await PHPhotoLibrary.shared().performChanges {
            let options = PHAssetResourceCreationOptions()
            options.originalFilename = file.name
            PHAssetCreationRequest.forAsset().addResource(with: .photo, data: file.data, options: options)
        }
    }

    private func fail(_ why: String) {
        let alert = UIAlertController(title: nil, message: why, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: String(localized: "OK"), style: .default))
        web?.present(alert)
    }
}

/// A picture's own bytes, named as the page names it (its path or its description).
struct PictureFile {
    var data: Data
    var type: UTType
    var name: String

    init?(data: Data, mime: String?, called: String) {
        guard !data.isEmpty else { return nil }
        self.data = data
        type = mime.flatMap { UTType(mimeType: $0) } ?? .png
        let last = (called as NSString).lastPathComponent
        let stem = (last as NSString).deletingPathExtension.trimmingCharacters(in: .whitespacesAndNewlines)
        let named = stem.isEmpty || stem.count > 80 || stem == "/" ? String(localized: "Picture") : stem
        name = "\(named).\(type.preferredFilenameExtension ?? "png")"
    }

    /// What `__rovePicture` answers: the bytes, or the address of a picture on another site, which the page may not read.
    init?(_ say: [String: Any]) async {
        let called = say["name"] as? String ?? ""
        if let data = (say["data"] as? String).flatMap({ Data(base64Encoded: $0) }) {
            self.init(data: data, mime: say["type"] as? String, called: called)
        } else if let url = (say["url"] as? String).flatMap(URL.init(string:)), ["http", "https"].contains(url.scheme ?? ""),
                  let (data, answer) = try? await URLSession.shared.data(from: url), answer.mimeType?.hasPrefix("image/") == true {
            self.init(data: data, mime: answer.mimeType, called: called)
        } else { return nil }
    }
}
