// purrbot for iPhone / iPad (Nat 2026-11-29: "build mobile app"). One screen: purrbot's own web app in a WKWebView,
// at a server the user adds by scanning (or pasting) the link that `purrbot pair` prints. The link carries the pairing
// token once; purrbot answers with a cookie that the web view keeps, so later launches open straight in.
// Several servers can be kept (e.g. this Mac and an agent box) and switched from the menu.
import SwiftUI
import AVFoundation

@main
struct PurrbotApp: App {
    @StateObject private var store = ServerStore()
    init() {
        // play sound even with the iPad's silent switch on, mixed with other apps' audio (the web view's chime and music)
        #if !os(macOS)
        try? AVAudioSession.sharedInstance().setCategory(.playback, options: [.mixWithOthers])
        try? AVAudioSession.sharedInstance().setActive(true)
        #endif
    }
    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(store)
                .preferredColorScheme(.dark)
                .onOpenURL { url in store.handle(url) }   // purrbot://pair?link=<https link>
        }
    }
}

struct Server: Codable, Identifiable, Equatable {
    var id = UUID()
    var name: String
    var base: URL          // https://host.ts.net:4748
    var pairLink: URL?     // kept only until the first load has set the cookie
    /// the pairing token (Keychain), for the native screens' API calls; nil for a server that is not purrbot
    var token: String? { Keychain.get(id.uuidString) }
    /// native screens: with the pairing token, or with none on the tailnet (purrbot trusts the owner's tailnet login)
    var client: PurrClient? { PurrClient(base: base, token: token ?? "") }
}

final class ServerStore: ObservableObject {
    @Published var servers: [Server] = []
    @Published var current: UUID?
    /// purrbot://open?session=<id>&cwd=<folder>[&terminal=1]: open one session straight away (links, testing)
    struct OpenRequest: Identifiable { let id = UUID(); let session: String; let cwd: String; let terminal: Bool; var machine: String? = nil; var pane: String? = nil }
    @Published var open: OpenRequest?
    private let key = "purrbot.servers"
    init() {
        if let d = UserDefaults.standard.data(forKey: key), let s = try? JSONDecoder().decode([Server].self, from: d) { servers = s }
        current = UUID(uuidString: UserDefaults.standard.string(forKey: key + ".current") ?? "") ?? servers.first?.id
    }
    var active: Server? { servers.first { $0.id == current } ?? servers.first }
    func save() {
        UserDefaults.standard.set(try? JSONEncoder().encode(servers), forKey: key)
        UserDefaults.standard.set(current?.uuidString, forKey: key + ".current")
    }
    /// Accepts the full pairing link (https://host:port/?pair=TOKEN) or a bare https address.
    @discardableResult
    func add(link raw: String, name: String? = nil) -> Bool {
        let t = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let url = URL(string: t), url.scheme == "https", let host = url.host else { return false }
        var c = URLComponents(); c.scheme = "https"; c.host = host; c.port = url.port
        guard let base = c.url else { return false }
        let pairValue = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "pair" }?.value
        let hasPair = pairValue != nil
        let label = name ?? host.components(separatedBy: ".").first ?? host
        if let i = servers.firstIndex(where: { $0.base == base }) {
            servers[i].pairLink = hasPair ? url : servers[i].pairLink; current = servers[i].id
            if let p = pairValue { Keychain.set(p, servers[i].id.uuidString) }
        } else {
            let s = Server(name: label, base: base, pairLink: hasPair ? url : nil)
            servers.append(s); current = s.id
            if let p = pairValue { Keychain.set(p, s.id.uuidString) }
        }
        save(); return true
    }
    func paired(_ id: UUID) {
        if let i = servers.firstIndex(where: { $0.id == id }) { servers[i].pairLink = nil; save() }
    }
    func remove(_ id: UUID) { Keychain.delete(id.uuidString); servers.removeAll { $0.id == id }; if current == id { current = servers.first?.id }; save() }
    func handle(_ url: URL) {
        let q = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems ?? []
        if url.scheme == "purrbot", url.host == "pane", let m = q.first(where: { $0.name == "machine" })?.value, let p = q.first(where: { $0.name == "pane" })?.value {
            open = OpenRequest(session: "", cwd: "", terminal: false, machine: m, pane: p); return
        }
        if url.scheme == "purrbot", url.host == "machines" { open = OpenRequest(session: "", cwd: "", terminal: false, machine: "*"); return }
        if url.scheme == "purrbot", url.host == "open", let s = q.first(where: { $0.name == "session" })?.value {
            open = OpenRequest(session: s, cwd: q.first(where: { $0.name == "cwd" })?.value ?? "", terminal: q.contains { $0.name == "terminal" && $0.value == "1" },
                               pane: q.first(where: { $0.name == "pane" })?.value)   // a session live in a local herdr pane
            return
        }
        if url.scheme == "purrbot", let link = URLComponents(url: url, resolvingAgainstBaseURL: false)?.queryItems?.first(where: { $0.name == "link" })?.value {
            add(link: link)
        } else if url.scheme == "https" { add(link: url.absoluteString) }
    }
}

struct RootView: View {
    @EnvironmentObject var store: ServerStore
    @State private var showAdd = false
    var body: some View {
        ZStack {
            Color(red: 0.086, green: 0.075, blue: 0.059).ignoresSafeArea()
            if let s = store.active, let c = s.client {
                MainTabs(server: s, client: c, showAdd: $showAdd).id(s.id)   // purrbot: native screens + the web app as a tab
            } else if let s = store.active {
                WebScreen(server: s, showAdd: $showAdd).id(s.id)              // any other server (e.g. the agent box): its web page
            } else {
                Welcome(showAdd: $showAdd)
            }
        }
        .fullScreenCover(isPresented: $showAdd) { AddServer().environmentObject(store) }   // full pages only, no floating sheets (Nat)
        .fullScreenCover(item: $store.open) { r in
            if let c = store.active?.client {
                if let m = r.machine {
                    NavigationStack {
                        Group {
                            if m == "*" { MachinesView(client: c) }
                            else { PaneScreen(client: c, machine: m, agent: PurrClient.MAgent(pane: r.pane ?? "", status: "", title: "\(m) · \(r.pane ?? "")", cwd: "", agent: "")) }
                        }
                        .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Done") { store.open = nil } } }
                    }
                } else if r.terminal { NativeTerminalScreen(client: c, title: "Terminal", sessionId: r.session, cwd: r.cwd) }
                else {
                    NavigationStack {
                        ChatView(client: c, title: "Session", sessionId: r.session, cwd: r.cwd, pane: r.pane)
                            .toolbar { ToolbarItem(placement: .topBarLeading) { Button("Done") { store.open = nil } } }
                    }
                }
            }
        }
    }
}

struct Welcome: View {
    @Binding var showAdd: Bool
    var body: some View {
        VStack(spacing: 18) {
            Image("Mascot").resizable().scaledToFit().frame(width: 120, height: 120).clipShape(RoundedRectangle(cornerRadius: 28))
            Text("purrbot").font(.system(size: 40, weight: .bold))
            Text("Your Claude Code bots, from anywhere on your tailnet.").multilineTextAlignment(.center).foregroundStyle(.secondary)
            VStack(alignment: .leading, spacing: 8) {
                Label("On your computer, open purrbot and pick Pair a phone (or run  purrbot pair)", systemImage: "1.circle.fill")
                    .fixedSize(horizontal: false, vertical: true)
                Label("Scan its QR code here, or paste the link", systemImage: "2.circle.fill")
                    .fixedSize(horizontal: false, vertical: true)
            }.font(.callout).padding().background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 16))
            Button { showAdd = true } label: {
                Label("Pair a computer", systemImage: "qrcode.viewfinder").font(.headline).frame(maxWidth: 280).padding(.vertical, 14)
            }.buttonStyle(.borderedProminent).tint(Color(red: 0.91, green: 0.54, blue: 0.17))
        }.padding(28).frame(maxWidth: 520)
    }
}
