import SafariServices
import UIKit
import WebKit

/// A link off the computer's page stays in the app: the app that claims it (GitHub, YouTube…) when one is
/// installed, else Safari as a sheet over Rove with Done to come back. Other schemes (mailto, tel) go to iOS.
enum OutsideLink {
    @MainActor static func open(_ url: URL, from view: UIView?) {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return UIApplication.shared.open(url) }
        UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { claimed in
            guard !claimed else { return }
            guard let view else { return UIApplication.shared.open(url) }
            let safari = SFSafariViewController(url: url)
            safari.preferredControlTintColor = Theme.accentUI
            safari.dismissButtonStyle = .done
            view.present(safari)
        }
    }
}

extension URL {
    /// The hosts rove-web takes for the computer's own (`isLoopbackHost`).
    var isLoopback: Bool {
        guard let host = host()?.lowercased() else { return false }
        return ["localhost", "::1", "[::1]"].contains(host) || host.hasSuffix(".localhost")
            || host.wholeMatch(of: /127(\.\d{1,3}){3}/) != nil
    }
}

/// A link to a page of Rove's own on this computer's address, other than the app's page itself.
enum HomeLink: Equatable {
    /// Carries a credential in its fragment: a session or space someone shared.
    case shared
    /// A space's address through the relay, and the computer it is on.
    case space(on: String)

    init?(_ url: URL) {
        let items = { (text: String?) in URLComponents(string: "?" + (text ?? ""))?.queryItems ?? [] }
        if items(url.fragment(percentEncoded: true)).contains(where: { ["code", "token"].contains($0.name) }) { self = .shared; return }
        let asked = items(url.query(percentEncoded: true))
        guard asked.contains(where: { $0.name == "space" }), let on = asked.first(where: { $0.name == "on" })?.value else { return nil }
        self = .space(on: on)
    }
}

extension URL {
    func with(query: String?) -> URL {
        guard let query, var parts = URLComponents(url: self, resolvingAgainstBaseURL: false) else { return self }
        parts.percentEncodedQuery = query
        return parts.url ?? self
    }
}

extension UIView {
    /// Shows a system screen over everything in this view's window, light or dark as the page is.
    func present(_ screen: UIViewController) {
        var top = window?.rootViewController
        while let shown = top?.presentedViewController { top = shown }
        if let web = self as? WKWebView { screen.overrideUserInterfaceStyle = web.pageStyle }
        top?.present(screen, animated: true)
    }
}

extension WKWebView {
    func share(_ item: URL, then: @escaping () -> Void = {}) {
        let sheet = UIActivityViewController(activityItems: [item], applicationActivities: nil)
        sheet.popoverPresentationController?.sourceView = self
        sheet.completionWithItemsHandler = { _, _, _, _ in then() }
        present(sheet)
    }

    /// Light or dark as the page is, which follows the theme picked in rove-web and not the phone.
    var pageStyle: UIUserInterfaceStyle {
        switch Theme.colorScheme(for: underPageBackgroundColor) {
        case .light: .light
        case .dark: .dark
        default: .unspecified
        }
    }
}
