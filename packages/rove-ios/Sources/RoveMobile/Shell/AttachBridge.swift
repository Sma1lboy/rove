import Foundation
import UIKit
import UniformTypeIdentifiers

struct AttachLabels: Equatable {
    var title: String
    var photos: String
    var camera: String
    var files: String
    var allowPhotos: String
    var openSettings: String
    var selectMore: String
    var noCamera: String
    var addCount: String
    var close: String

    static var defaults: AttachLabels {
        AttachLabels(
            title: String(localized: "Add to session"),
            photos: String(localized: "Photos"),
            camera: String(localized: "Camera"),
            files: String(localized: "Add files"),
            allowPhotos: String(localized: "Allow photo access to show recent photos"),
            openSettings: String(localized: "Settings"),
            selectMore: String(localized: "More"),
            noCamera: String(localized: "No camera available on this device"),
            addCount: String(localized: "Add ({count})"),
            close: String(localized: "Close")
        )
    }
}

struct AttachSelection: Equatable {
    static let maxCount = 10
    private(set) var ids: [String] = []

    var count: Int { ids.count }
    var isEmpty: Bool { ids.isEmpty }

    func order(of id: String) -> Int? {
        ids.firstIndex(of: id).map { $0 + 1 }
    }

    @discardableResult
    mutating func toggle(_ id: String) -> Bool {
        if let idx = ids.firstIndex(of: id) {
            ids.remove(at: idx)
            return true
        }
        guard ids.count < Self.maxCount else { return false }
        ids.append(id)
        return true
    }

    func formatAddLabel(template: String) -> String {
        template.replacingOccurrences(of: "{count}", with: "\(count)")
    }
}

struct AttachRequest: Identifiable, Equatable {
    var id: String
    var labels: AttachLabels

    static func parse(_ raw: Any) -> AttachRequest? {
        guard let dict = raw as? [String: Any],
              let id = dict["id"] as? String, !id.isEmpty else { return nil }
        let d = AttachLabels.defaults
        let map = dict["labels"] as? [String: String] ?? [:]
        let pick = { (key: String, fallback: String) -> String in
            guard let v = map[key], !v.isEmpty else { return fallback }
            return v
        }
        return AttachRequest(
            id: id,
            labels: AttachLabels(
                title: pick("title", d.title),
                photos: pick("photos", d.photos),
                camera: pick("camera", d.camera),
                files: pick("files", d.files),
                allowPhotos: pick("allowPhotos", d.allowPhotos),
                openSettings: pick("openSettings", d.openSettings),
                selectMore: pick("selectMore", d.selectMore),
                noCamera: pick("noCamera", d.noCamera),
                addCount: pick("addCount", d.addCount),
                close: pick("close", d.close)
            )
        )
    }
}

struct AttachPayload: Equatable {
    var name: String
    var mime: String
    var data: Data

    var jsObject: [String: String] {
        ["name": name, "mime": mime, "data": data.base64EncodedString()]
    }
}

enum AttachOutcome {
    case picked([AttachPayload])
    case failed(String)
    case cancelled
}

struct AttachSession: Identifiable {
    let request: AttachRequest
    let deliver: (AttachOutcome) -> Void
    var id: String { request.id }
}

enum AttachEncoding {
    /// Bridge-safe ceiling for one native-to-WKWebView file transfer.
    static let maxBytes = 25 * 1024 * 1024

    enum Failure: LocalizedError, Equatable {
        case unreadable
        case tooLarge(String)

        var errorDescription: String? {
            switch self {
            case .unreadable: String(localized: "Could not read that attachment")
            case .tooLarge(let name): String(localized: "\(name) is larger than 25 MB")
            }
        }
    }

    static func photoPayload(data: Data, suggestedName: String?) throws -> AttachPayload {
        if let mime = AttachmentLogic.sniff(data), mime != "application/pdf", data.count <= maxBytes {
            return AttachPayload(name: resolvedName(suggestedName, mime: mime), mime: mime, data: data)
        }
        guard let image = UIImage(data: data) else { throw Failure.unreadable }
        return try imagePayload(image, suggestedName: suggestedName)
    }

    static func imagePayload(_ image: UIImage, suggestedName: String? = nil) throws -> AttachPayload {
        let normalized = normalizeOrientation(image)
        guard let jpeg = jpegUnderCap(normalized) else { throw Failure.unreadable }
        return AttachPayload(name: resolvedName(suggestedName, mime: "image/jpeg"), mime: "image/jpeg", data: jpeg)
    }

    static func filePayload(at url: URL) throws -> AttachPayload {
        let accessed = url.startAccessingSecurityScopedResource()
        defer { if accessed { url.stopAccessingSecurityScopedResource() } }
        let name = url.lastPathComponent.isEmpty ? "file" : url.lastPathComponent
        let data = try Data(contentsOf: url)
        let extMime = UTType(filenameExtension: url.pathExtension)?.preferredMIMEType
        if extMime == "image/heic" || extMime == "image/heif" {
            return try photoPayload(data: data, suggestedName: name)
        }
        guard data.count <= maxBytes else { throw Failure.tooLarge(name) }
        let mime = extMime ?? AttachmentLogic.sniff(data) ?? "application/octet-stream"
        return AttachPayload(name: name, mime: mime, data: data)
    }

    static func resolvedName(_ raw: String?, mime: String) -> String {
        let ext = fileExtension(for: mime)
        let trimmed = raw?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        guard !trimmed.isEmpty else { return "photo.\(ext)" }
        let base = URL(fileURLWithPath: trimmed).deletingPathExtension().lastPathComponent
        let stem = base.isEmpty ? "photo" : base
        let currentExt = URL(fileURLWithPath: trimmed).pathExtension.lowercased()
        if mime == "image/jpeg", ["jpg", "jpeg"].contains(currentExt) { return "\(stem).\(currentExt)" }
        if currentExt == ext { return "\(stem).\(currentExt)" }
        return "\(stem).\(ext)"
    }

    private static func fileExtension(for mime: String) -> String {
        switch mime {
        case "image/png": "png"
        case "image/gif": "gif"
        case "image/webp": "webp"
        case "application/pdf": "pdf"
        default: "jpg"
        }
    }

    private static func normalizeOrientation(_ image: UIImage) -> UIImage {
        guard image.imageOrientation != .up else { return image }
        let format = UIGraphicsImageRendererFormat()
        format.scale = image.scale
        return UIGraphicsImageRenderer(size: image.size, format: format).image { _ in
            image.draw(in: CGRect(origin: .zero, size: image.size))
        }
    }

    private static func jpegUnderCap(_ image: UIImage) -> Data? {
        if let raw = image.jpegData(compressionQuality: 0.88), raw.count <= maxBytes { return raw }
        var scale: CGFloat = 0.85
        while scale > 0.1 {
            let size = CGSize(width: image.size.width * scale, height: image.size.height * scale)
            let format = UIGraphicsImageRendererFormat()
            format.scale = 1
            let out = UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.82) { _ in
                image.draw(in: CGRect(origin: .zero, size: size))
            }
            if out.count <= maxBytes { return out }
            scale *= 0.72
        }
        return nil
    }
}
