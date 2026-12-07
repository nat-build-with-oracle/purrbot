import SwiftUI
import WebKit

// purrbot's web app, full screen. The first load of a new server uses its pairing link (the server sets the
// purrbot_pair cookie and redirects); after that the plain address opens straight in. Pull down to reload.
struct WebScreen: View {
    let server: Server
    @Binding var showAdd: Bool
    var route: String? = nil      // a page of the web app (its hash, e.g. "/office"); nil = the home page
    var menu = true               // the server menu (switch, pair, reload, forget) in the top corner
    @EnvironmentObject var store: ServerStore
    @State private var loading = true
    @State private var failed: String?
    @State private var reloadTick = 0
    var body: some View {
        ZStack(alignment: .topTrailing) {
            PurrWebView(url: address, reloadTick: reloadTick, loading: $loading, failed: $failed) { finalURL in
                if server.pairLink != nil, finalURL.query?.contains("pair=") != true { store.paired(server.id) }
            }
            .ignoresSafeArea(edges: .bottom)
            if loading { ProgressView().tint(.orange).padding(.top, 60).frame(maxWidth: .infinity) }
            if let f = failed {
                VStack(spacing: 12) {
                    Image(systemName: "wifi.exclamationmark").font(.largeTitle).foregroundStyle(.orange)
                    Text("Can't reach \(server.name)").font(.headline)
                    Text(f).font(.footnote).foregroundStyle(.secondary).multilineTextAlignment(.center)
                    Text("Is this device on the tailnet, and is purrbot running?").font(.footnote).foregroundStyle(.secondary)
                    Button("Try again") { failed = nil; reloadTick += 1 }.buttonStyle(.borderedProminent).tint(.orange)
                }.padding(24).background(.black.opacity(0.85), in: RoundedRectangle(cornerRadius: 20)).padding(30)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            if menu { Menu {
                ForEach(store.servers) { s in
                    Button { store.current = s.id; store.save() } label: { Label(s.name, systemImage: s.id == server.id ? "checkmark" : "desktopcomputer") }
                }
                Divider()
                Button { showAdd = true } label: { Label("Pair another computer", systemImage: "qrcode.viewfinder") }
                Button { reloadTick += 1 } label: { Label("Reload", systemImage: "arrow.clockwise") }
                Button(role: .destructive) { store.remove(server.id) } label: { Label("Forget \(server.name)", systemImage: "trash") }
            } label: {
                Image(systemName: "ellipsis.circle.fill").font(.title2).symbolRenderingMode(.hierarchical).foregroundStyle(.orange)
                    .padding(10)
            }
            .padding(.trailing, 6).padding(.top, 64) }  // under purrbot's own header bar, not on its buttons
        }
    }
    // the home page pairs a new server (pairLink); a page by route opens after that, with the cookie the home page set
    var address: URL {
        guard let route else { return server.pairLink ?? server.base }
        var c = URLComponents(url: server.base, resolvingAgainstBaseURL: false)!
        c.fragment = route
        return c.url ?? server.base
    }
}

struct PurrWebView: UIViewRepresentable {
    let url: URL
    let reloadTick: Int
    @Binding var loading: Bool
    @Binding var failed: String?
    var onFinish: (URL) -> Void
    func makeCoordinator() -> Coordinator { Coordinator(self) }
    func makeUIView(context: Context) -> WKWebView {
        let cfg = WKWebViewConfiguration()
        // sound (Nat: "ใน iPad ไม่มีเสียง"): the chime, the awakening music and the voice play without a tap first
        cfg.allowsInlineMediaPlayback = true
        cfg.mediaTypesRequiringUserActionForPlayback = []
        cfg.websiteDataStore = .default()                 // keeps the pairing cookie across launches
        cfg.allowsInlineMediaPlayback = true
        let wv = WKWebView(frame: .zero, configuration: cfg)
        wv.navigationDelegate = context.coordinator
        wv.uiDelegate = context.coordinator
        wv.allowsBackForwardNavigationGestures = true
        wv.isOpaque = false; wv.backgroundColor = UIColor(red: 0.086, green: 0.075, blue: 0.059, alpha: 1)
        wv.scrollView.contentInsetAdjustmentBehavior = .automatic
        let rc = UIRefreshControl(); rc.tintColor = .orange
        rc.addTarget(context.coordinator, action: #selector(Coordinator.pull(_:)), for: .valueChanged)
        wv.scrollView.refreshControl = rc
        context.coordinator.lastTick = reloadTick
        wv.load(URLRequest(url: url))
        return wv
    }
    func updateUIView(_ wv: WKWebView, context: Context) {
        if context.coordinator.lastTick != reloadTick { context.coordinator.lastTick = reloadTick; wv.load(URLRequest(url: url)) }
    }
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let parent: PurrWebView; var lastTick = 0
        init(_ p: PurrWebView) { parent = p }
        @objc func pull(_ rc: UIRefreshControl) { (rc.superview?.superview as? WKWebView)?.reload(); rc.endRefreshing() }
        func webView(_ w: WKWebView, didStartProvisionalNavigation n: WKNavigation!) { parent.loading = true; parent.failed = nil }
        func webView(_ w: WKWebView, didFinish n: WKNavigation!) { parent.loading = false; if let u = w.url { parent.onFinish(u) } }
        func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) { parent.loading = false; parent.failed = e.localizedDescription }
        func webView(_ w: WKWebView, didFail n: WKNavigation!, withError e: Error) { parent.loading = false }
        // links to other sites (GitHub, maps) open in Safari, not inside the app
        func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
            if let u = a.request.url, a.navigationType == .linkActivated, u.host != parent.url.host { UIApplication.shared.open(u); return decisionHandler(.cancel) }
            decisionHandler(.allow)
        }
        func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures f: WKWindowFeatures) -> WKWebView? {
            if let u = a.request.url { UIApplication.shared.open(u) }; return nil
        }
        func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
            let a = UIAlertController(title: nil, message: m, preferredStyle: .alert); a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first?.present(a, animated: true)
        }
        func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage m: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
            let a = UIAlertController(title: nil, message: m, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) }); a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first?.present(a, animated: true)
        }
        func webView(_ w: WKWebView, runJavaScriptTextInputPanelWithPrompt p: String, defaultText d: String?, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
            let a = UIAlertController(title: nil, message: p, preferredStyle: .alert); a.addTextField { $0.text = d }
            a.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) }); a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(a.textFields?.first?.text) })
            UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow?.rootViewController }.first?.present(a, animated: true)
        }
    }
}
