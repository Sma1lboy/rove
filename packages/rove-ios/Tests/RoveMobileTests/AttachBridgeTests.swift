import XCTest
import SwiftUI
import UIKit
@testable import RoveMobile

final class AttachBridgeTests: XCTestCase {
    func testParseAcceptsLocalizedLabelsAndFallsBack() {
        let req = AttachRequest.parse([
            "id": "attach-1",
            "labels": ["title": "添加到会话", "photos": "相册"],
        ])
        XCTAssertEqual(req?.id, "attach-1")
        XCTAssertEqual(req?.labels.title, "添加到会话")
        XCTAssertEqual(req?.labels.photos, "相册")
        XCTAssertEqual(req?.labels.camera, AttachLabels.defaults.camera)
        XCTAssertNil(AttachRequest.parse(["id": ""]))
        XCTAssertNil(AttachRequest.parse("not-a-dict"))
    }

    func testPhotoPayloadKeepsPNGAndNormalizesHEICName() throws {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 4, height: 4))
        let png = renderer.pngData { ctx in
            Theme.paperUI.setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 4, height: 4))
        }
        let payload = try AttachEncoding.photoPayload(data: png, suggestedName: "IMG_0001.HEIC")
        XCTAssertEqual(payload.mime, "image/png")
        XCTAssertEqual(payload.name, "IMG_0001.png")
        XCTAssertEqual(payload.data, png)
    }

    func testImagePayloadEncodesJPEGAndRejectsCorruptData() throws {
        let renderer = UIGraphicsImageRenderer(size: CGSize(width: 8, height: 8))
        let image = renderer.image { ctx in
            Theme.paperUI.setFill()
            ctx.fill(CGRect(x: 0, y: 0, width: 8, height: 8))
        }
        let payload = try AttachEncoding.imagePayload(image, suggestedName: "IMG_4799.HEIC")
        XCTAssertEqual(payload.mime, "image/jpeg")
        XCTAssertEqual(payload.name, "IMG_4799.jpg")
        XCTAssertEqual(AttachmentLogic.sniff(payload.data), "image/jpeg")

        XCTAssertThrowsError(try AttachEncoding.photoPayload(data: Data([0x01, 0x02, 0x03]), suggestedName: nil))
    }

    func testResolvedNameRules() {
        XCTAssertEqual(AttachEncoding.resolvedName(nil, mime: "image/jpeg"), "photo.jpg")
        XCTAssertEqual(AttachEncoding.resolvedName("shot.jpeg", mime: "image/jpeg"), "shot.jpeg")
        XCTAssertEqual(AttachEncoding.resolvedName("IMG_1234.HEIC", mime: "image/jpeg"), "IMG_1234.jpg")
        XCTAssertEqual(AttachEncoding.resolvedName("clip.png", mime: "image/png"), "clip.png")
    }

    func testThemeColorSchemeMatchesPageLuminance() {
        XCTAssertEqual(Theme.colorScheme(for: Theme.css("#141413")), .dark)
        XCTAssertEqual(Theme.colorScheme(for: Theme.css("#FAF9F5")), .light)
        XCTAssertNil(Theme.colorScheme(for: nil))
    }

    func testSelectionMultiPickOrderCapAndFormat() {
        var sel = AttachSelection()
        XCTAssertTrue(sel.isEmpty)
        XCTAssertTrue(sel.toggle("a"))
        XCTAssertTrue(sel.toggle("b"))
        XCTAssertTrue(sel.toggle("c"))
        XCTAssertEqual(sel.order(of: "a"), 1)
        XCTAssertEqual(sel.order(of: "b"), 2)
        XCTAssertEqual(sel.order(of: "c"), 3)
        XCTAssertEqual(sel.formatAddLabel(template: "添加 ({count})"), "添加 (3)")

        XCTAssertTrue(sel.toggle("b"))
        XCTAssertNil(sel.order(of: "b"))
        XCTAssertEqual(sel.order(of: "a"), 1)
        XCTAssertEqual(sel.order(of: "c"), 2)
        XCTAssertEqual(sel.formatAddLabel(template: "Add ({count})"), "Add (2)")

        for i in 0..<8 { XCTAssertTrue(sel.toggle("extra-\(i)")) }
        XCTAssertEqual(sel.count, AttachSelection.maxCount)
        XCTAssertFalse(sel.toggle("overflow"))
        XCTAssertEqual(sel.count, AttachSelection.maxCount)
    }

    @MainActor
    func testAttachSheetSnapshot() throws {
        guard let dir = ProcessInfo.processInfo.environment["ROVE_IOS_SHOT_DIR"], !dir.isEmpty else {
            throw XCTSkip("set ROVE_IOS_SHOT_DIR to capture native attach sheet screenshots")
        }
        let name = ProcessInfo.processInfo.environment["ROVE_IOS_SHOT_NAME"] ?? "ios-attach"
        let zh = ProcessInfo.processInfo.environment["ROVE_IOS_SHOT_ZH"] == "1"
        let labels = zh
            ? AttachLabels(
                title: "添加到会话",
                photos: "相册",
                camera: "拍照",
                files: "添加文件",
                allowPhotos: "允许访问相册以显示最近照片",
                openSettings: "去设置",
                selectMore: "更多",
                noCamera: "当前设备没有可用相机",
                addCount: "添加 ({count})",
                close: "关闭"
            )
            : AttachLabels.defaults
        let session = AttachSession(request: AttachRequest(id: "shot-1", labels: labels)) { _ in }
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              let window = scene.windows.first else {
            XCTFail("no key window")
            return
        }
        let photoPaths = (ProcessInfo.processInfo.environment["ROVE_IOS_SHOT_PHOTOS"] ?? "")
            .split(separator: ":")
            .map(String.init)
        let previewPhotos = photoPaths.compactMap { UIImage(contentsOfFile: $0) }
        let previewSelected = (ProcessInfo.processInfo.environment["ROVE_IOS_SHOT_SELECTED"] ?? "")
            .split(separator: ",")
            .compactMap { Int($0) }
        struct Host: View {
            let session: AttachSession
            let previewPhotos: [UIImage]
            let previewSelected: [Int]
            @State private var shown = false
            var body: some View {
                Theme.paper.ignoresSafeArea()
                    .onAppear { shown = true }
                    .sheet(isPresented: $shown) {
                        AttachSheet(
                            session: session,
                            previewPhotos: previewPhotos.isEmpty ? nil : previewPhotos,
                            previewSelected: previewSelected
                        ) {
                            shown = false
                        }
                    }
            }
        }
        window.rootViewController = UIHostingController(
            rootView: Host(session: session, previewPhotos: previewPhotos, previewSelected: previewSelected)
        )
        window.makeKeyAndVisible()
        let wait = expectation(description: "render")
        DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { wait.fulfill() }
        waitForExpectations(timeout: 5)
        let ready = (dir as NSString).appendingPathComponent(name + ".ready")
        let done = (dir as NSString).appendingPathComponent(name + ".done")
        FileManager.default.createFile(atPath: ready, contents: Data())
        let deadline = Date().addingTimeInterval(15)
        while Date() < deadline, !FileManager.default.fileExists(atPath: done) {
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
    }
}
