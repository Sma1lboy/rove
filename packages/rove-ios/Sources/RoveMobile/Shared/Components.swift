import SwiftUI

// Screen and sheet building blocks in the quill grammar (DESIGN.md "Component grammar").
// Every new screen composes these instead of system Form/List chrome.

/// Kicker label over its content — one field or group of a form.
struct FormSection<Content: View>: View {
    var label: String
    var trailing: String? = nil
    @ViewBuilder var content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                Theme.kicker(label)
                Spacer()
                if let trailing { Theme.kicker(trailing) }
            }
            content
        }
    }
}

/// Prose hint under a field: system face, muted.
struct Hint: View {
    var text: String
    var body: some View {
        Text(text).font(Theme.face(14)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
    }
}

/// A failure line. Error red is for failures only.
struct ErrorLine: View {
    var text: String
    var body: some View {
        Text(text).font(Theme.mono(12)).foregroundStyle(Theme.error)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Two mono lines: what is empty, and what fills it.
struct EmptyState: View {
    var title: String
    var detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(Theme.mono(13, .medium)).foregroundStyle(Theme.ink)
            Text(detail).font(Theme.mono(12)).foregroundStyle(Theme.muted).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Choose-one row of mono tiles; the selected tile takes the accent wash (the pairing preset grammar).
struct ChoiceTiles<Value: Hashable>: View {
    var options: [Value]
    @Binding var selection: Value
    var label: (Value) -> String
    var fill = true

    var body: some View {
        HStack(spacing: 6) {
            ForEach(options, id: \.self) { option in
                let on = option == selection
                Button { withAnimation(Theme.spring) { selection = option } } label: {
                    Text(label(option))
                        .font(Theme.mono(13, on ? .semibold : .regular))
                        .foregroundStyle(on ? Theme.accent : Theme.ink)
                        .lineLimit(1)
                        .padding(.horizontal, 12)
                        .frame(maxWidth: fill ? .infinity : nil, minHeight: 40)
                        .selectableTile(on)
                }
                .buttonStyle(.pressable)
                .accessibilityAddTraits(on ? .isSelected : [])
            }
        }
    }
}

/// The full-width primary action, quill record-bar grammar: accent fill when enabled,
/// inset when not; `destructive` swaps in the error slot (deleting is not an accent action).
struct PrimaryBar: View {
    var label: String
    var enabled = true
    var destructive = false
    var busy = false
    /// Accessibility identifier: an English constant, never derived from the (localized) label.
    var identifier: String
    var action: () -> Void

    var body: some View {
        Button { Haptic.play(); action() } label: {
            HStack(spacing: 10) {
                Text(label).font(Theme.mono(16, .semibold))
                Spacer()
                if busy { BrailleSpinner(size: 14, tint: Theme.paper) } else { Text("→").font(Theme.mono(16, .semibold)) }
            }
            .foregroundStyle(enabled ? Theme.paper : Theme.muted)
            .padding(.horizontal, 18)
            .frame(height: 56)
            .background(enabled ? (destructive ? Theme.error : Theme.accent) : Theme.inset,
                        in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        }
        .buttonStyle(.pressable)
        .disabled(!enabled || busy)
        .accessibilityIdentifier(identifier)
    }
}

/// rove-web's phone button (ui/phone.tsx `PhoneActions`, ui/glass.ts): a rounded square, 52 pt at radius 14 or 44 pt at
/// radius 12 when `compact` (meta type); accent-filled when `primary`, neutral glass otherwise; sans semibold body type.
struct PhoneButton: View {
    var label: String
    var primary = false
    var compact = false
    var enabled = true
    var systemImage: String? = nil
    /// Accessibility identifier: an English constant, never derived from the (localized) label.
    var identifier: String
    var action: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: compact ? 12 : 14, style: .continuous)
        Button { Haptic.play(); action() } label: {
            HStack(spacing: 8) {
                if let systemImage { Image(systemName: systemImage) }
                Text(label).lineLimit(1)
            }
            .font(Theme.face(compact ? 14 : 16, .semibold))
            .foregroundStyle(primary ? Theme.paper : Theme.ink)
            .padding(.horizontal, compact ? 12 : 14)
            .frame(maxWidth: compact ? nil : .infinity, minHeight: compact ? 44 : 52)
            .background { shape.fill(primary ? Theme.accent : Theme.glassFill).shadow(color: Theme.glassShadow, radius: 4, y: 2) }
            .overlay { if !primary { shape.strokeBorder(Theme.glassEdge, lineWidth: 0.5) } }
            .opacity(enabled ? 1 : 0.5)
        }
        .buttonStyle(.pressable)
        .disabled(!enabled)
        .accessibilityIdentifier(identifier)
    }
}

/// Sheet chrome: mono title row with a `close` text button, scrolling body, optional primary bar.
/// Solid paper, no system navigation bar.
struct SheetScaffold<Content: View>: View {
    var title: String
    var kicker: String? = nil
    var error: String? = nil
    var primary: PrimaryBar? = nil
    @ViewBuilder var content: Content
    @Environment(\.dismiss) private var dismiss
    @Environment(\.verticalSizeClass) private var verticalSize
    @State private var keyboardUp = false

    /// Landscape with the keyboard up leaves ~190 pt: the title row goes and the primary bar scrolls with
    /// the form, so the field being typed in keeps the room.
    private var typingInShortWindow: Bool { keyboardUp && verticalSize == .compact }

    var body: some View {
        VStack(spacing: 0) {
            if !typingInShortWindow {
                HStack(alignment: .firstTextBaseline) {
                    VStack(alignment: .leading, spacing: 4) {
                        if let kicker { Theme.kicker(kicker) }
                        Text(title).font(Theme.face(20, .semibold)).foregroundStyle(Theme.ink)
                            .accessibilityAddTraits(.isHeader)
                    }
                    Spacer()
                    Button { dismiss() } label: {
                        Text(primary?.destructive == true ? String(localized: "cancel") : String(localized: "close"))
                            .font(Theme.mono(14)).foregroundStyle(Theme.muted).frame(minWidth: 44, minHeight: 36)
                    }
                    .buttonStyle(.pressable)
                    .accessibilityIdentifier("sheetClose")
                }
                .padding(.horizontal, 20)
                .padding(.top, 18)
                .padding(.bottom, 8)
            }
            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    content
                    if typingInShortWindow { footer }
                }
                .padding(.horizontal, 20)
                .padding(.vertical, 8)
            }
            .scrollDismissesKeyboard(.interactively)
            .keyboardBarMargin()
            if !typingInShortWindow { footer.padding(.horizontal, 16).padding(.vertical, 8) }
        }
        .trackKeyboard($keyboardUp)
        .quillSheetChrome()
    }

    @ViewBuilder private var footer: some View {
        if error != nil || primary != nil {
            VStack(alignment: .leading, spacing: 8) {
                if let error { ErrorLine(text: error) }
                primary
            }
        }
    }
}

/// The app's sheets, one look: paper body, and the `Theme.scrim` drawn by `RootView` in place of the
/// system dim (enabling background interaction is what removes the system dim). Tapping the scrim
/// dismisses the topmost sheet, as tapping the system dim did.
struct QuillSheetChrome: ViewModifier {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var id = UUID()

    func body(content: Content) -> some View {
        content
            .background(Theme.paper.ignoresSafeArea())
            .safeAreaInset(edge: .top, spacing: 0) { if model.demo { DemoStrip() } }
            .keyboardDoneButton(active: model.sheets.last == id)
            .presentationBackground(Theme.paper)
            .presentationBackgroundInteraction(.enabled(upThrough: .large))
            .onAppear { withAnimation(Theme.spring) { model.sheets.append(id) } }
            .onDisappear { withAnimation(Theme.spring) { model.sheets.removeAll { $0 == id } } }
            .onChange(of: model.dismissSheet) { _, target in if target == id { dismiss() } }
    }
}

extension View {
    func quillSheetChrome() -> some View { modifier(QuillSheetChrome()) }
}

/// The one modal scrim, under every sheet; owned by `RootView`.
struct SheetScrim: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        if let top = model.sheets.last {
            Theme.scrim
                .ignoresSafeArea()
                .onTapGesture { model.dismissSheet = top }
                .transition(.opacity)
                .accessibilityHidden(true)
        }
    }
}

/// One tappable list row: mono label, optional detail, chevron-free (rows are the affordance).
struct ActionRow: View {
    var title: String
    var detail: String? = nil
    var tint: Color = Theme.ink
    var action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack {
                Text(title).font(Theme.mono(14, .medium)).foregroundStyle(tint)
                Spacer()
                if let detail { Text(detail).font(Theme.mono(12)).foregroundStyle(Theme.muted).lineLimit(1) }
            }
            .padding(.horizontal, 14)
            .frame(minHeight: 46)
        }
        .buttonStyle(RowButtonStyle())
    }
}

/// A multi-line prompt editor on a surface tile, with a muted placeholder.
struct PromptEditor: View {
    @Binding var text: String
    var placeholder: String
    var minHeight: CGFloat = 120

    var body: some View {
        ZStack(alignment: .topLeading) {
            if text.isEmpty {
                Text(placeholder).font(Theme.face(16)).foregroundStyle(Theme.muted)
                    .padding(.horizontal, 13).padding(.vertical, 12)
                    .allowsHitTesting(false)
            }
            TextEditor(text: $text)
                .font(Theme.face(16))
                .foregroundStyle(Theme.ink)
                .tint(Theme.accent)
                .scrollContentBackground(.hidden)
                .padding(.horizontal, 8).padding(.vertical, 4)
                .frame(minHeight: minHeight)
        }
        .tile()
    }
}
