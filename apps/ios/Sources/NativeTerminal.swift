import GhosttyTerminal
import SwiftUI
import UIKit

// The Terminal view, native: libghostty draws it (the same engine as Ghostty and Heeler, via libghostty-spm),
// and the bytes come from purrbot's own /api/term WebSocket, the one the web app's ghostty-web uses.
// Wire format (server.ts termHandlers): binary frames = terminal output; text frames = JSON
// {type: attached|exit|takenover}; we send {type:"input", data}, {type:"resize", cols, rows}.
@MainActor
final class TermLink: ObservableObject {
    enum State: Equatable { case connecting, live(String), exited(Int), closed(String) }
    @Published var state: State = .connecting
    private var task: URLSessionWebSocketTask?
    private(set) lazy var session = InMemoryTerminalSession(
        write: { [weak self] data in Task { @MainActor in self?.send(["type": "input", "data": String(decoding: data, as: UTF8.self)]) } },
        resize: { [weak self] v in Task { @MainActor in self?.resized(Int(v.columns), Int(v.rows)) } })
    private let client: PurrClient; private let query: [URLQueryItem]
    private var size = (cols: 100, rows: 30), started = false

    init(client: PurrClient, sessionId: String?, cwd: String, pane: String? = nil) {
        self.client = client
        var q = [URLQueryItem(name: "cwd", value: cwd.isEmpty ? "~" : cwd)]
        if let s = sessionId, !s.isEmpty { q.append(URLQueryItem(name: "session", value: s)) }
        if let p = pane { q.append(URLQueryItem(name: "pane", value: p)) }
        query = q
    }

    /// connect once the surface knows its grid, so the PTY starts at the right size
    private var pending: DispatchWorkItem?
    private func resized(_ cols: Int, _ rows: Int) {
        guard cols > 0, rows > 0 else { return }
        size = (cols, rows)
        if started { send(["type": "resize", "cols": cols, "rows": rows]); return }
        // the first sizes arrive while the page is still laying out (a half-width grid); start the PTY once the
        // size has been still for 250 ms, so claude draws at the real width from its first frame
        pending?.cancel()
        let w = DispatchWorkItem { [weak self] in self?.connect() }
        pending = w
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25, execute: w)
    }

    func connect() {
        started = true
        var c = URLComponents(url: client.base, resolvingAgainstBaseURL: false)!
        c.scheme = c.scheme == "https" ? "wss" : "ws"; c.path = "/api/term"
        c.queryItems = query + [URLQueryItem(name: "cols", value: "\(size.cols)"), URLQueryItem(name: "rows", value: "\(size.rows)")]
        var r = URLRequest(url: c.url!)
        r.setValue("Bearer \(client.token)", forHTTPHeaderField: "Authorization")
        let t = URLSession.shared.webSocketTask(with: r)
        task = t; t.resume(); read(t)
    }

    private func read(_ t: URLSessionWebSocketTask) {
        t.receive { [weak self] result in
            Task { @MainActor in
                guard let self, self.task === t else { return }
                switch result {
                case .failure(let e): if case .live = self.state { self.state = .closed(e.localizedDescription) } else if self.state == .connecting { self.state = .closed(e.localizedDescription) }
                case .success(.data(let d)): self.session.receive(d); self.read(t)
                case .success(.string(let s)):
                    if let o = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any] {
                        switch o["type"] as? String {
                        case "attached": self.state = .live(o["command"] as? String ?? "")
                        case "exit": self.state = .exited(o["code"] as? Int ?? 0)
                        case "takenover": self.state = .closed("taken over in another window")
                        case "error": self.state = .closed(o["error"] as? String ?? "error")
                        default: break
                        }
                    }
                    self.read(t)
                @unknown default: self.read(t)
                }
            }
        }
    }

    private func send(_ o: [String: Any]) {
        guard let task, let d = try? JSONSerialization.data(withJSONObject: o) else { return }
        task.send(.string(String(decoding: d, as: UTF8.self))) { _ in }
    }

    func close() { send(["type": "end"]); task?.cancel(with: .normalClosure, reason: nil); task = nil }
}

struct GhosttySurface: UIViewRepresentable {
    let link: TermLink
    func makeUIView(context: Context) -> TerminalView {
        let v = TerminalView(frame: .zero)
        v.configuration = TerminalSurfaceOptions(backend: .inMemory(link.session))
        v.controller = TerminalController(theme: TerminalTheme(light: .afterglow, dark: .afterglow)) { $0.withBackgroundOpacity(0) }
        v.backgroundColor = .clear; v.isOpaque = false
        DispatchQueue.main.async { _ = v.becomeFirstResponder() }
        return v
    }
    func updateUIView(_ v: TerminalView, context: Context) { v.fitToSize() }
    static func dismantleUIView(_ v: TerminalView, coordinator: ()) {}
}

/// Full page (Nat: no floating pages): the live terminal for a session, or a local herdr pane.
struct NativeTerminalScreen: View {
    let title: String
    @StateObject var link: TermLink
    @Environment(\.dismiss) var dismiss
    init(client: PurrClient, title: String, sessionId: String?, cwd: String, pane: String? = nil) {
        self.title = title
        _link = StateObject(wrappedValue: TermLink(client: client, sessionId: sessionId, cwd: cwd, pane: pane))
    }
    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 12) {
                Button { link.close(); dismiss() } label: {
                    Label("Back", systemImage: "chevron.left").font(.headline)
                }.tint(ginger)
                Text(title).font(.headline).lineLimit(1)
                Spacer()
                status
            }
            .padding(.horizontal, 14).padding(.vertical, 10)
            .background(Color(red: 0.11, green: 0.11, blue: 0.12))
            GhosttySurface(link: link).background(Color(red: 0.13, green: 0.13, blue: 0.13))
                .ignoresSafeArea(.container, edges: .bottom)
        }
        .background(Color(red: 0.13, green: 0.13, blue: 0.13).ignoresSafeArea())
        .statusBarHidden()
    }
    @ViewBuilder var status: some View {
        switch link.state {
        case .connecting: Label("Connecting", systemImage: "circle.dotted").font(.caption).foregroundStyle(.secondary)
        case .live: Label("Live · Ghostty", systemImage: "circle.fill").font(.caption).foregroundStyle(.green)
        case .exited(let c): Text("Exited \(c)").font(.caption).foregroundStyle(.secondary)
        case .closed(let r): Text(r).font(.caption).foregroundStyle(.orange).lineLimit(1)
        }
    }
}

/// The terminal inside the chat page (the web's Terminal view): no header of its own, the page's toggle is the way back.
struct InlineTerminal: View {
    @StateObject var link: TermLink
    init(client: PurrClient, sessionId: String?, cwd: String, pane: String? = nil) {
        _link = StateObject(wrappedValue: TermLink(client: client, sessionId: sessionId, cwd: cwd, pane: pane))
    }
    var body: some View {
        ZStack(alignment: .topTrailing) {
            GhosttySurface(link: link).background(Color(red: 0.13, green: 0.13, blue: 0.13))
            Group {
                switch link.state {
                case .connecting: Label("Connecting", systemImage: "circle.dotted").foregroundStyle(.secondary)
                case .live: Label("Live · Ghostty", systemImage: "circle.fill").foregroundStyle(.green)
                case .exited(let c): Text("Exited \(c)").foregroundStyle(.secondary)
                case .closed(let r): Text(r).foregroundStyle(.orange).lineLimit(1)
                }
            }
            .font(.caption).padding(.horizontal, 10).padding(.vertical, 5).background(.ultraThinMaterial, in: Capsule()).padding(8)
        }
        .background(Color(red: 0.13, green: 0.13, blue: 0.13).ignoresSafeArea())
        .onDisappear { link.close() }
    }
}
