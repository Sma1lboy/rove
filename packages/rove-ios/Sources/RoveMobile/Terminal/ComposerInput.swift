import SwiftUI
import UIKit

struct ComposerInput: UIViewRepresentable {
    @Binding var text: String
    let placeholder: String
    let send: () -> Void

    func makeUIView(context: Context) -> ComposerTextView {
        let view = ComposerTextView()
        view.backgroundColor = .clear
        view.textContainerInset = .zero
        view.textContainer.lineFragmentPadding = 0
        view.font = UIFontMetrics(forTextStyle: .body).scaledFont(
            for: .monospacedSystemFont(ofSize: 14, weight: .regular), maximumPointSize: 22.4)
        view.adjustsFontForContentSizeCategory = true
        view.textColor = UIColor(Theme.ink)
        view.autocapitalizationType = .none
        view.autocorrectionType = .no
        view.returnKeyType = .send
        view.accessibilityIdentifier = "composerField"
        view.setContentCompressionResistancePriority(.defaultLow, for: .horizontal)
        view.delegate = context.coordinator
        return view
    }

    func updateUIView(_ view: ComposerTextView, context: Context) {
        view.send = send
        view.accessibilityLabel = placeholder
        if view.markedTextRange == nil && view.text != text { view.text = text }
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: ComposerTextView, context: Context) -> CGSize? {
        guard let width = proposal.width, width.isFinite, let font = uiView.font else { return nil }
        let size = uiView.sizeThatFits(CGSize(width: width, height: .greatestFiniteMagnitude))
        return CGSize(width: width, height: min(size.height, ceil(font.lineHeight * 5)))
    }

    func makeCoordinator() -> Coordinator { Coordinator(text: $text) }

    final class Coordinator: NSObject, UITextViewDelegate {
        let text: Binding<String>
        init(text: Binding<String>) { self.text = text }

        func textViewDidChange(_ textView: UITextView) {
            text.wrappedValue = textView.text
        }
    }
}

final class ComposerTextView: UITextView {
    var send: (() -> Void)?
    override func insertText(_ text: String) {
        guard text == "\n" else { return super.insertText(text) }
        if markedTextRange != nil {
            unmarkText()
        } else {
            send?()
        }
    }

    override var keyCommands: [UIKeyCommand]? {
        let newline = UIKeyCommand(input: "\r", modifierFlags: .shift, action: #selector(insertNewlineInDraft))
        newline.wantsPriorityOverSystemBehavior = true
        return (super.keyCommands ?? []) + [newline]
    }

    @objc func insertNewlineInDraft() {
        if markedTextRange == nil { super.insertText("\n") }
    }
}
