import Observation
import Photos
import PhotosUI
import SwiftUI
import UIKit
import UniformTypeIdentifiers

@MainActor @Observable
final class RecentPhotosModel {
    private(set) var status: PHAuthorizationStatus = PHPhotoLibrary.authorizationStatus(for: .readWrite)
    private(set) var assets: [PHAsset] = []
    @ObservationIgnored let manager = PHCachingImageManager()
    private static let limit = 24

    func loadIfNeeded() async {
        status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        if status == .notDetermined {
            status = await PHPhotoLibrary.requestAuthorization(for: .readWrite)
        }
        refresh()
    }

    func refresh() {
        status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
        guard status == .authorized || status == .limited else {
            assets = []
            return
        }
        let options = PHFetchOptions()
        options.sortDescriptors = [NSSortDescriptor(key: "creationDate", ascending: false)]
        options.fetchLimit = Self.limit
        let fetched = PHAsset.fetchAssets(with: .image, options: options)
        var list: [PHAsset] = []
        list.reserveCapacity(fetched.count)
        fetched.enumerateObjects { asset, _, _ in list.append(asset) }
        assets = list
    }

    func export(_ asset: PHAsset) async throws -> AttachPayload {
        let filename = PHAssetResource.assetResources(for: asset).first?.originalFilename
        let data: Data = try await withCheckedThrowingContinuation { continuation in
            let options = PHImageRequestOptions()
            options.deliveryMode = .highQualityFormat
            options.isNetworkAccessAllowed = true
            options.version = .current
            var settled = false
            PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, info in
                guard !settled else { return }
                settled = true
                if let data {
                    continuation.resume(returning: data)
                } else if let err = info?[PHImageErrorKey] as? Error {
                    continuation.resume(throwing: err)
                } else {
                    continuation.resume(throwing: AttachEncoding.Failure.unreadable)
                }
            }
        }
        return try AttachEncoding.photoPayload(data: data, suggestedName: filename)
    }
}

struct AttachSheet: View {
    var session: AttachSession
    var previewPhotos: [UIImage]? = nil
    var previewSelected: [Int] = []
    var dismiss: () -> Void

    @State private var photos = RecentPhotosModel()
    @State private var selection = AttachSelection()
    @State private var showPhotos = false
    @State private var showCamera = false
    @State private var showFiles = false
    @State private var busy = false
    @State private var error: String?
    @State private var finished = false
    @State private var sheetHeight: CGFloat = 340

    private var labels: AttachLabels { session.request.labels }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            header
            recentStrip
            actionCard
            if let error {
                ErrorLine(text: error)
                    .padding(.horizontal, 18)
                    .padding(.top, 10)
                    .accessibilityIdentifier("attachSheetError")
            }
        }
        .padding(.bottom, 16)
        .background(
            GeometryReader { geo in
                Theme.surface.preference(key: SheetHeightKey.self, value: geo.size.height)
            }
        )
        .onPreferenceChange(SheetHeightKey.self) { height in
            if height > 120 { sheetHeight = height }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(Theme.surface.ignoresSafeArea())
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("attachSheet")
        .presentationDetents([.height(max(240, sheetHeight + 12))])
        .presentationDragIndicator(.visible)
        .presentationCornerRadius(24)
        .presentationBackground(Theme.surface)
        .task {
            if previewPhotos == nil {
                await photos.loadIfNeeded()
            } else if selection.isEmpty {
                for idx in previewSelected { selection.toggle("preview-\(idx)") }
            }
        }
        .onDisappear {
            if !finished { session.deliver(.cancelled) }
        }
        .sheet(isPresented: $showPhotos) {
            PhotoLibraryPicker { results in
                showPhotos = false
                guard !results.isEmpty else { return }
                loadPickedPhotos(results)
            }
            .ignoresSafeArea()
        }
        .fullScreenCover(isPresented: $showCamera) {
            CameraPicker(
                onCapture: { image in
                    showCamera = false
                    finishWith { [try AttachEncoding.imagePayload(image, suggestedName: "camera.jpg")] }
                },
                onCancel: { showCamera = false }
            )
            .ignoresSafeArea()
        }
        .sheet(isPresented: $showFiles) {
            DocumentPicker(
                onPick: { urls in
                    showFiles = false
                    guard !urls.isEmpty else { return }
                    finishWith { try urls.map(AttachEncoding.filePayload(at:)) }
                },
                onCancel: { showFiles = false }
            )
            .ignoresSafeArea()
        }
    }

    private var header: some View {
        ZStack {
            Text(labels.title)
                .font(Theme.face(17, .semibold))
                .foregroundStyle(Theme.ink)
                .lineLimit(1)
                .padding(.horizontal, 96)
            HStack {
                Button {
                    Haptic.play()
                    close()
                } label: {
                    Image(systemName: "xmark")
                        .font(Theme.face(15, .medium))
                        .foregroundStyle(Theme.ink)
                        .frame(width: 38, height: 38)
                        .background(Theme.inset, in: Circle())
                        .overlay(Circle().stroke(Theme.line, lineWidth: 0.5))
                        .frame(width: 44, height: 44, alignment: .leading)
                }
                .buttonStyle(.pressable)
                .accessibilityLabel(labels.close)
                .accessibilityIdentifier("attachCloseButton")
                Spacer()
                if selection.isEmpty {
                    Button {
                        Haptic.play()
                        error = nil
                        showPhotos = true
                    } label: {
                        Text(labels.photos)
                            .font(Theme.face(16, .medium))
                            .foregroundStyle(Theme.ink)
                            .padding(.horizontal, 4)
                            .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
                    }
                    .buttonStyle(.pressable)
                    .disabled(busy)
                    .accessibilityIdentifier("attachPhotosButton")
                } else {
                    Button {
                        addSelectedPhotos()
                    } label: {
                        Group {
                            if busy {
                                BrailleSpinner(size: 13)
                            } else {
                                Text(selection.formatAddLabel(template: labels.addCount))
                                    .font(Theme.face(15, .semibold))
                                    .foregroundStyle(Theme.paper)
                            }
                        }
                        .padding(.horizontal, 14)
                        .frame(height: 36)
                        .background(Theme.accent, in: Capsule())
                        .frame(minHeight: 44, alignment: .trailing)
                    }
                    .buttonStyle(.pressable)
                    .disabled(busy)
                    .accessibilityIdentifier("attachAddSelectedButton")
                }
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 18)
        .padding(.bottom, 12)
    }

    @ViewBuilder
    private var recentStrip: some View {
        if let previewPhotos, !previewPhotos.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 8) {
                    ForEach(Array(previewPhotos.enumerated()), id: \.offset) { idx, image in
                        let key = "preview-\(idx)"
                        PhotoTileFrame(thumb: image, order: selection.order(of: key), loading: false) {
                            toggleSelection(key)
                        }
                    }
                }
                .padding(.horizontal, 16)
            }
            .frame(height: 124)
            .padding(.bottom, 14)
            .accessibilityIdentifier("attachRecentPhotos")
        } else if photos.status == .authorized || photos.status == .limited, !photos.assets.isEmpty {
            ScrollView(.horizontal, showsIndicators: false) {
                LazyHStack(spacing: 8) {
                    ForEach(photos.assets, id: \.localIdentifier) { asset in
                        let id = asset.localIdentifier
                        let order = selection.order(of: id)
                        RecentPhotoTile(
                            asset: asset,
                            manager: photos.manager,
                            order: order,
                            loading: busy && order != nil
                        ) {
                            toggleSelection(id)
                        }
                        .disabled(busy)
                    }
                    if photos.status == .limited {
                        Button {
                            Haptic.play()
                            presentLimitedPicker()
                        } label: {
                            VStack(spacing: 6) {
                                Image(systemName: "plus")
                                    .font(Theme.face(20, .medium))
                                    .foregroundStyle(Theme.ink)
                                Text(labels.selectMore)
                                    .font(Theme.face(12, .medium))
                                    .foregroundStyle(Theme.muted)
                            }
                            .frame(width: 100, height: 124)
                            .background(Theme.inset, in: RoundedRectangle(cornerRadius: 12, style: .continuous))
                            .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(Theme.line, lineWidth: 0.5))
                        }
                        .buttonStyle(.pressable)
                        .disabled(busy)
                    }
                }
                .padding(.horizontal, 16)
            }
            .frame(height: 124)
            .padding(.bottom, 14)
            .accessibilityIdentifier("attachRecentPhotos")
        } else if photos.status == .denied || photos.status == .restricted {
            HStack(spacing: 10) {
                Image(systemName: "photo.on.rectangle")
                    .font(Theme.face(16, .regular))
                    .foregroundStyle(Theme.muted)
                Text(labels.allowPhotos)
                    .font(Theme.face(13))
                    .foregroundStyle(Theme.muted)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 8)
                Button {
                    Haptic.play()
                    if let url = URL(string: UIApplication.openSettingsURLString) {
                        UIApplication.shared.open(url)
                    }
                } label: {
                    Text(labels.openSettings)
                        .font(Theme.face(14, .semibold))
                        .foregroundStyle(Theme.accent)
                        .frame(minHeight: 44)
                }
                .buttonStyle(.pressable)
            }
            .padding(.horizontal, 14)
            .padding(.vertical, 6)
            .background(Theme.inset, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .padding(.horizontal, 16)
            .padding(.bottom, 12)
        }
    }

    private var actionCard: some View {
        VStack(spacing: 0) {
            actionRow(icon: "camera", label: labels.camera, identifier: "attachCameraButton") {
                guard UIImagePickerController.isSourceTypeAvailable(.camera) else {
                    error = labels.noCamera
                    return
                }
                error = nil
                showCamera = true
            }
            Rectangle()
                .fill(Theme.line)
                .frame(height: 0.5)
                .padding(.leading, 54)
            actionRow(icon: "doc.badge.plus", label: labels.files, identifier: "attachFilesButton") {
                error = nil
                showFiles = true
            }
        }
        .background(Theme.inset, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        .padding(.horizontal, 16)
    }

    private func actionRow(icon: String, label: String, identifier: String, action: @escaping () -> Void) -> some View {
        Button {
            Haptic.play()
            action()
        } label: {
            HStack(spacing: 14) {
                Image(systemName: icon)
                    .font(Theme.face(19, .regular))
                    .foregroundStyle(Theme.ink)
                    .frame(width: 24)
                Text(label)
                    .font(Theme.face(16, .medium))
                    .foregroundStyle(Theme.ink)
                Spacer()
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(.pressable)
        .disabled(busy)
        .accessibilityIdentifier(identifier)
    }

    private func toggleSelection(_ id: String) {
        guard !busy else { return }
        error = nil
        if selection.toggle(id) {
            Haptic.play()
        } else {
            Haptic.play("warning")
        }
    }

    private func addSelectedPhotos() {
        guard !busy, !selection.isEmpty else { return }
        Haptic.play()
        error = nil
        let byId = Dictionary(uniqueKeysWithValues: photos.assets.map { ($0.localIdentifier, $0) })
        let ordered = selection.ids.compactMap { byId[$0] }
        guard !ordered.isEmpty else { return }
        busy = true
        Task {
            do {
                var payloads: [AttachPayload] = []
                payloads.reserveCapacity(ordered.count)
                for asset in ordered {
                    payloads.append(try await photos.export(asset))
                }
                complete(.picked(payloads))
            } catch {
                busy = false
                self.error = error.localizedDescription
            }
        }
    }

    private func loadPickedPhotos(_ results: [PHPickerResult]) {
        guard !busy else { return }
        error = nil
        busy = true
        Task {
            do {
                var payloads: [AttachPayload] = []
                for result in results {
                    if let payload = try await loadItem(result.itemProvider) {
                        payloads.append(payload)
                    }
                }
                if payloads.isEmpty {
                    busy = false
                } else {
                    complete(.picked(payloads))
                }
            } catch {
                busy = false
                self.error = error.localizedDescription
            }
        }
    }

    private func loadItem(_ provider: NSItemProvider) async throws -> AttachPayload? {
        guard provider.hasItemConformingToTypeIdentifier(UTType.image.identifier) else { return nil }
        let name = provider.suggestedName
        let data: Data = try await withCheckedThrowingContinuation { continuation in
            provider.loadDataRepresentation(forTypeIdentifier: UTType.image.identifier) { data, err in
                if let data {
                    continuation.resume(returning: data)
                } else {
                    continuation.resume(throwing: err ?? AttachEncoding.Failure.unreadable)
                }
            }
        }
        return try AttachEncoding.photoPayload(data: data, suggestedName: name)
    }

    private func finishWith(_ work: @escaping () throws -> [AttachPayload]) {
        guard !busy else { return }
        error = nil
        busy = true
        Task {
            do {
                let payloads = try work()
                complete(.picked(payloads))
            } catch {
                busy = false
                self.error = error.localizedDescription
            }
        }
    }

    private func complete(_ outcome: AttachOutcome) {
        finished = true
        session.deliver(outcome)
        dismiss()
    }

    private func close() {
        finished = true
        session.deliver(.cancelled)
        dismiss()
    }

    private func presentLimitedPicker() {
        guard let scene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              var top = scene.windows.first(where: \.isKeyWindow)?.rootViewController else { return }
        while let shown = top.presentedViewController { top = shown }
        PHPhotoLibrary.shared().presentLimitedLibraryPicker(from: top) { _ in
            Task { @MainActor in photos.refresh() }
        }
    }
}

private struct SheetHeightKey: PreferenceKey {
    static var defaultValue: CGFloat = 0
    static func reduce(value: inout CGFloat, nextValue: () -> CGFloat) {
        value = max(value, nextValue())
    }
}

private struct PhotoTileFrame: View {
    var thumb: UIImage?
    var order: Int?
    var loading: Bool
    var onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            ZStack(alignment: .topTrailing) {
                ZStack {
                    Theme.inset
                    if let thumb {
                        Image(uiImage: thumb)
                            .resizable()
                            .scaledToFill()
                    }
                    if loading {
                        Theme.scrim
                        BrailleSpinner(size: 16)
                    }
                }
                .frame(width: 100, height: 124)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(order != nil ? Theme.accent : Theme.line, lineWidth: order != nil ? 2 : 0.5)
                )
                selectionBadge
                    .padding(6)
            }
        }
        .buttonStyle(.pressable)
    }

    @ViewBuilder
    private var selectionBadge: some View {
        if let order {
            Text("\(order)")
                .font(Theme.face(12, .bold))
                .foregroundStyle(Theme.paper)
                .frame(width: 24, height: 24)
                .background(Theme.accent, in: Circle())
                .overlay(Circle().stroke(Theme.Terminal.foreground, lineWidth: 1.5))
        } else {
            Circle()
                .fill(Theme.scrim)
                .frame(width: 22, height: 22)
                .overlay(Circle().stroke(Theme.Terminal.foreground, lineWidth: 1.5))
        }
    }
}

private struct RecentPhotoTile: View {
    var asset: PHAsset
    var manager: PHCachingImageManager
    var order: Int?
    var loading: Bool
    var onTap: () -> Void

    @State private var thumb: UIImage?
    @State private var requestId: PHImageRequestID = PHInvalidImageRequestID

    var body: some View {
        PhotoTileFrame(thumb: thumb, order: order, loading: loading, onTap: onTap)
            .onAppear(perform: loadThumb)
            .onDisappear(perform: cancelThumb)
    }

    private func loadThumb() {
        guard thumb == nil else { return }
        let options = PHImageRequestOptions()
        options.deliveryMode = .opportunistic
        options.resizeMode = .fast
        options.isNetworkAccessAllowed = true
        requestId = manager.requestImage(
            for: asset,
            targetSize: CGSize(width: 240, height: 300),
            contentMode: .aspectFill,
            options: options
        ) { image, _ in
            if let image { thumb = image }
        }
    }

    private func cancelThumb() {
        if requestId != PHInvalidImageRequestID {
            manager.cancelImageRequest(requestId)
            requestId = PHInvalidImageRequestID
        }
    }
}
