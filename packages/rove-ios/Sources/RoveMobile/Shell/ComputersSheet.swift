import SwiftUI

/// Every paired computer: open one, forget one, or pair another.
struct ComputersSheet: View {
    var model: ShellModel
    var scheme: ColorScheme? = nil
    var close: () -> Void
    @State private var adding = false
    /// Forgetting drops the only copy of the link, so it asks first.
    @State private var forgetting: ShellComputer?
    /// Half height for the list; the pairing screen needs all of it.
    @State private var detent = PresentationDetent.medium

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(model.computers) { row($0) }
                        .onDelete { forgetting = $0.first.map { model.computers[$0] } }
                }
                Section {
                    Button { Haptic.play(); adding = true } label: {
                        Label { Text("Pair another computer") } icon: { Image(systemName: "plus") }
                            .font(Theme.face(17)).foregroundStyle(Theme.accent).frame(minHeight: 32)
                    }
                    .accessibilityIdentifier("pairAnotherButton")
                } footer: {
                    Text("Hold two fingers on the page to come back here.").font(Theme.face(13)).foregroundStyle(Theme.muted)
                }
                .listRowBackground(Theme.surface)
            }
            .scrollContentBackground(.hidden)
            .background(Theme.paper.ignoresSafeArea())
            .navigationTitle("Computers")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { EditButton().accessibilityIdentifier("editComputers") }
                ToolbarItem(placement: .topBarTrailing) {
                    Button("Done") { close() }.fontWeight(.semibold).accessibilityIdentifier("computersDone")
                }
            }
            .navigationDestination(isPresented: $adding) {
                ShellPairingView(model: model, scheme: scheme, onDone: { adding = false; close() })
                    .navigationBarTitleDisplayMode(.inline)
            }
            .alert("Forget \(forgetting?.display ?? "")?",
                   isPresented: Binding(get: { forgetting != nil }, set: { if !$0 { forgetting = nil } }),
                   presenting: forgetting) { computer in
                Button("Forget", role: .destructive) { Haptic.play("medium"); withAnimation { model.forget(computer) } }
                Button("Cancel", role: .cancel) {}
            } message: { _ in
                Text("This phone has to be paired again to open it.")
            }
        }
        .tint(Theme.accent)
        .preferredColorScheme(scheme)
        .presentationDetents([.medium, .large], selection: $detent)
        .presentationDragIndicator(.visible)
        .onChange(of: adding) { _, on in detent = on ? .large : .medium }
    }

    private func row(_ computer: ShellComputer) -> some View {
        let current = computer == model.current
        return Button { Haptic.play(); model.use(computer); close() } label: {
            HStack(spacing: 12) {
                Image(systemName: "desktopcomputer").font(Theme.face(17)).foregroundStyle(Theme.muted).frame(width: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(computer.display).font(Theme.face(17)).foregroundStyle(Theme.ink).lineLimit(1)
                    Text(computer.route).font(Theme.face(13)).foregroundStyle(Theme.muted).lineLimit(1)
                }
                Spacer()
                if current {
                    Image(systemName: "checkmark").font(Theme.face(17, .semibold)).foregroundStyle(Theme.accent)
                        .accessibilityHidden(true)
                }
            }
            .frame(minHeight: 44)
            .contentShape(Rectangle())
        }
        .accessibilityAddTraits(current ? .isSelected : [])
        .swipeActions(allowsFullSwipe: false) {
            Button("Forget") { forgetting = computer }.tint(Theme.error)
        }
        .contextMenu {
            Button(role: .destructive) { forgetting = computer } label: { Label("Forget", systemImage: "trash") }
        }
        .listRowBackground(Theme.surface)
    }
}

extension ShellComputer {
    /// How the phone gets there, under the name in the list. Never the fragment, which is the password.
    var route: String {
        if relayCode != nil { return String(localized: "Encrypted relay") }
        return name == nil ? String(localized: "Direct link") : origin
    }
}
