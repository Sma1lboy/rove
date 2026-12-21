import SafariServices
import UIKit

/// A link off the computer's page stays in the app: the app that claims it (GitHub, YouTube…) when one is
/// installed, else Safari as a sheet over Rove with Done to come back. Other schemes (mailto, tel) go to iOS.
enum OutsideLink {
    @MainActor static func open(_ url: URL, from view: UIView?) {
        guard ["http", "https"].contains(url.scheme?.lowercased() ?? "") else { return UIApplication.shared.open(url) }
        UIApplication.shared.open(url, options: [.universalLinksOnly: true]) { claimed in
            guard !claimed else { return }
            guard var top = view?.window?.rootViewController else { return UIApplication.shared.open(url) }
            while let shown = top.presentedViewController { top = shown }
            let safari = SFSafariViewController(url: url)
            safari.preferredControlTintColor = UIColor(Theme.accent)
            safari.dismissButtonStyle = .done
            top.present(safari, animated: true)
        }
    }
}
