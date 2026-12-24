import Foundation
#if os(iOS)
import UIKit
#elseif os(macOS)
import AppKit
import WebKit
#endif

/// Paper is a device. The kernel makes a sheet: a page of its own, made only of text it escaped, with no script, no link
/// and nothing to load. This hands it to the system's own print window, which knows the printers and the paper sizes.
@MainActor
enum Paper {
    /// Whether this device can print at all: power bit 8388608. A watch can't.
    static var can: Bool {
        #if os(iOS)
        return UIPrintInteractionController.isPrintingAvailable
        #elseif os(macOS)
        return true
        #else
        return false
        #endif
    }

    #if os(macOS)
    /// Kept until the print window has the pages; dropped earlier, it prints nothing.
    private static var view: WKWebView?
    private static var waiter: Waiter?
    #endif

    static func print(_ sheet: String, not: @escaping () -> Void) {
        #if os(iOS)
        let job = UIPrintInfo(dictionary: nil)
        job.jobName = "Heme"
        job.outputType = .general
        let window = UIPrintInteractionController.shared
        window.printInfo = job
        // The same engine as Safari's, without script: the sheet's own page breaks and right-to-left hold.
        window.printFormatter = UIMarkupTextPrintFormatter(markupText: sheet)
        window.present(animated: true) { _, _, error in if error != nil { not() } }
        #elseif os(macOS)
        let config = WKWebViewConfiguration()
        config.defaultWebpagePreferences.allowsContentJavaScript = false
        let w = WKWebView(frame: NSRect(x: 0, y: 0, width: 800, height: 1100), configuration: config)
        let waiter = Waiter { [weak w] in
            guard let w else { return not() }
            let job = w.printOperation(with: NSPrintInfo.shared.copy() as? NSPrintInfo ?? NSPrintInfo())
            job.showsPrintPanel = true
            job.showsProgressPanel = true
            job.view?.frame = w.bounds
            if let at = NSApp.keyWindow { job.runModal(for: at, delegate: nil, didRun: nil, contextInfo: nil) } else { job.run() }
        }
        w.navigationDelegate = waiter
        view = w
        Paper.waiter = waiter
        w.loadHTMLString(sheet, baseURL: nil)
        #else
        not()
        #endif
    }
}

#if os(macOS)
/// Prints once the sheet is laid out, and lets nothing else load in its place.
private final class Waiter: NSObject, WKNavigationDelegate {
    let then: () -> Void
    init(_ then: @escaping () -> Void) { self.then = then }
    func webView(_: WKWebView, didFinish _: WKNavigation!) { then() }
    func webView(_: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        decisionHandler(a.request.url?.absoluteString == "about:blank" ? .allow : .cancel)
    }
}
#endif
