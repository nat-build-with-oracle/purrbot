import SwiftUI

enum ChatItem: Identifiable {
    case user(UUID, String)
    case assistant(UUID, String)
    case thinking(UUID, String)
    case tool(UUID, String, String)          // name, one-line summary
    case approval(String, String, String)    // approval id, tool, input summary
    case meta(UUID, String)
    var id: String {
        switch self {
        case .user(let u, _), .assistant(let u, _), .thinking(let u, _), .tool(let u, _, _), .meta(let u, _): return u.uuidString
        case .approval(let a, _, _): return a
        }
    }
}

func toolSummary(_ name: String, _ input: JSONValue?) -> String {
    guard let i = input else { return "" }
    for k in ["command", "file_path", "path", "pattern", "url", "query", "description"] { if let v = i[k] { return v.description } }
    return i.description
}

// one session, native: the recent history, then live turns streamed from /api/turn
struct ChatView: View {
    let client: PurrClient; let title: String
    @State var sessionId: String?
    let cwd: String
    @State private var items: [ChatItem] = []
    @State private var text = ""
    @State private var busy = false
    @State private var loading = true
    @State private var task: Task<Void, Never>?
    @State private var view: String = "chat"      // the web's ViewSwitch: "chat" | "terminal"
    @State private var remoteBusy = false          // a turn running from elsewhere (web, another device): /api/working
    var working: Bool { busy || remoteBusy }
    /// a session live in a herdr pane on this computer: chat types into the pane, Terminal attaches to it
    var pane: String? = nil
    init(client: PurrClient, title: String, sessionId: String?, cwd: String, pane: String? = nil) {
        self.client = client; self.title = title; _sessionId = State(initialValue: sessionId); self.cwd = cwd; self.pane = pane
    }
    var body: some View {
        VStack(spacing: 0) {
            header
            Group {
                if view == "terminal", sessionId != nil {
                    InlineTerminal(client: client, sessionId: pane == nil ? sessionId : nil, cwd: cwd, pane: pane).id("term-" + (sessionId ?? ""))
                } else { chatBody }
            }.frame(maxHeight: .infinity)
        }
        .navigationTitle(title).navigationBarTitleDisplayMode(.inline)
        .task { await loadHistory() }
        .task(id: sessionId) { await pollWorking() }
        .onDisappear { task?.cancel() }
    }

    /// same as the web header: Chat | Terminal (Terminal off while a chat turn writes the session: one writer),
    /// and Stop while the session is working, whoever started the turn
    var header: some View {
        HStack(spacing: 12) {
            if working {
                HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Working").font(.caption).foregroundStyle(.secondary) }
            }
            Spacer()
            if working, sessionId != nil {
                Button(role: .destructive) { stop() } label: { Label("Stop", systemImage: "stop.fill").font(.subheadline.weight(.semibold)) }
                    .buttonStyle(.borderedProminent).tint(.red)
            }
            // on the right (Nat)
            Picker("View", selection: $view) {
                Label("Chat", systemImage: "message").tag("chat")
                Label("Terminal", systemImage: "terminal").tag("terminal")
            }
            .pickerStyle(.segmented).frame(width: 240)
            .disabled(sessionId == nil || (working && pane == nil))   // a herdr pane can always be attached
        }
        .padding(.horizontal, 14).padding(.vertical, 8)
        .background(Color(red: 0.1, green: 0.1, blue: 0.1))
    }

    var chatBody: some View {
        VStack(spacing: 0) {
            ScrollViewReader { sv in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if loading { ProgressView().frame(maxWidth: .infinity).padding(.top, 40) }
                        if !loading && items.isEmpty { Text("Say what you want this bot to do.").foregroundStyle(.secondary).frame(maxWidth: .infinity).padding(.top, 60) }
                        ForEach(items) { row($0) }
                        if busy { HStack(spacing: 6) { ProgressView().controlSize(.small); Text("Working…").font(.caption).foregroundStyle(.secondary) }.id("busy") }
                        Color.clear.frame(height: 1).id("end")
                    }.padding(.horizontal, 14).padding(.vertical, 10)
                }
                .defaultScrollAnchor(.bottom)                         // back from Terminal: land on the newest message
                .onAppear { DispatchQueue.main.async { sv.scrollTo("end", anchor: .bottom) } }
                .onChange(of: items.count) { withAnimation { sv.scrollTo("end") } }
                .onChange(of: loading) { sv.scrollTo("end") }
            }
            composer
        }
    }

    func stop() { if let s = sessionId { Task { await client.stop(s); remoteBusy = false } } }
    func pollWorking() async {
        while !Task.isCancelled {
            if let s = sessionId, let w = try? await client.working() { remoteBusy = w.contains(s) }
            try? await Task.sleep(for: .seconds(3))
        }
    }

    @ViewBuilder func row(_ it: ChatItem) -> some View {
        switch it {
        case .user(_, let t):
            HStack { Spacer(minLength: 40); Text(t).padding(10).background(ginger.opacity(0.22), in: RoundedRectangle(cornerRadius: 16)) }
        case .assistant(_, let t):
            Text((try? AttributedString(markdown: t, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(t))
                .textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
        case .thinking(_, let t):
            DisclosureGroup { Text(t).font(.caption).foregroundStyle(.secondary) } label: { Label("Thinking", systemImage: "brain").font(.caption).foregroundStyle(.secondary) }
        case .tool(_, let n, let s):
            HStack(spacing: 6) {
                Image(systemName: "wrench.and.screwdriver").font(.caption2).foregroundStyle(ginger)
                Text(n).font(.caption.weight(.semibold))
                Text(s).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1)
            }.padding(8).frame(maxWidth: .infinity, alignment: .leading).background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 10))
        case .approval(let id, let tool, let s):
            VStack(alignment: .leading, spacing: 8) {
                Label("\(tool) wants to run", systemImage: "lock.fill").font(.subheadline.weight(.semibold)).foregroundStyle(ginger)
                Text(s).font(.caption.monospaced()).lineLimit(4)
                HStack {
                    Button("Allow") { answer(id, true) }.buttonStyle(.borderedProminent).tint(ginger)
                    Button("Always allow") { answer(id, true, always: true) }.buttonStyle(.bordered)
                    Button("Deny", role: .destructive) { answer(id, false) }.buttonStyle(.bordered)
                }
            }.padding(12).background(ginger.opacity(0.1), in: RoundedRectangle(cornerRadius: 14)).overlay(RoundedRectangle(cornerRadius: 14).stroke(ginger.opacity(0.5)))
        case .meta(_, let t):
            Text(t).font(.caption).foregroundStyle(.secondary).frame(maxWidth: .infinity)
        }
    }

    var composer: some View {
        HStack(alignment: .bottom, spacing: 10) {
            TextField("Message", text: $text, axis: .vertical).lineLimit(1...6)
                .padding(10).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 18))
            if working {
                Button { stop() } label: { Image(systemName: "stop.circle.fill").font(.system(size: 32)) }.tint(.white)
            } else {
                Button { send() } label: { Image(systemName: "arrow.up.circle.fill").font(.system(size: 32)) }
                    .tint(ginger).disabled(text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }.padding(.horizontal, 12).padding(.vertical, 8).background(.bar)
    }

    func clean(_ s: String) -> String {
        var t = s
        while let r = t.range(of: "<system-reminder>"), let e = t.range(of: "</system-reminder>", range: r.upperBound..<t.endIndex) { t.removeSubrange(r.lowerBound..<e.upperBound) }
        return t.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    func loadHistory() async {
        defer { loading = false }
        guard let id = sessionId, let msgs = try? await client.history(id) else { return }
        var out: [ChatItem] = []
        for m in msgs.suffix(80) {
            for b in m.blocks {
                switch b.type {
                case "text": let t = clean(b.text ?? ""); if !t.isEmpty { out.append(m.role == "user" ? .user(UUID(), t) : .assistant(UUID(), t)) }
                case "thinking": if let t = b.text, !t.isEmpty { out.append(.thinking(UUID(), t)) }
                case "tool_use": out.append(.tool(UUID(), b.name ?? "tool", toolSummary(b.name ?? "", b.input)))
                default: break
                }
            }
        }
        if msgs.count > 80 { out.insert(.meta(UUID(), "Earlier messages are in the Web tab"), at: 0) }
        items = out
    }

    func send() {
        let p = text.trimmingCharacters(in: .whitespacesAndNewlines); guard !p.isEmpty else { return }
        if pane != nil, let s = sessionId {        // live in herdr: type into the pane, then follow the transcript
            text = ""; items.append(.user(UUID(), p))
            Task {
                if !(await client.sendLive(s, p)) { items.append(.meta(UUID(), "Could not type into the pane")) }
                for _ in 0..<40 { try? await Task.sleep(for: .seconds(3)); await loadHistory() }
            }
            return
        }
        text = ""; items.append(.user(UUID(), p)); busy = true
        var live: UUID? = nil
        task = Task {
            do {
                for try await e in client.turn(prompt: p, cwd: cwd, sessionId: sessionId) {
                    switch e.type {
                    case "init": if let s = e.sessionId { sessionId = s }
                    case "delta":
                        if let id = live, let i = items.firstIndex(where: { $0.id == id.uuidString }), case .assistant(_, let t) = items[i] { items[i] = .assistant(id, t + (e.text ?? "")) }
                        else { let id = UUID(); live = id; items.append(.assistant(id, e.text ?? "")) }
                    case "assistant":
                        for b in e.blocks ?? [] where b.type == "tool_use" { items.append(.tool(UUID(), b.name ?? "tool", toolSummary(b.name ?? "", b.input))); live = nil }
                    case "recall": items.append(.meta(UUID(), "Remembered \(e.hits?.count ?? 0) notes · \(Int(e.ms ?? 0)) ms"))
                    case "approval": if let id = e.id { items.append(.approval(id, e.tool ?? "tool", toolSummary(e.tool ?? "", e.input))) }
                    case "approval_done": if let id = e.id { items.removeAll { $0.id == id }; items.append(.meta(UUID(), e.allow == true ? "Allowed" : "Denied")) }
                    case "error": items.append(.meta(UUID(), "⚠️ \(e.message ?? "error")"))
                    case "result": live = nil
                    default: break
                    }
                }
            } catch { items.append(.meta(UUID(), "⚠️ \(error.localizedDescription)")) }
            busy = false
        }
    }

    func answer(_ id: String, _ allow: Bool, always: Bool = false) {
        Task { await client.approve(id, allow: allow, always: always) }
    }
}


/// The session's terminal, full screen: purrbot's own Terminal view for this session. The pairing token goes in the
/// URL once; the server answers with a cookie and a redirect that keeps the #/s/<id>?view=terminal part.
struct TerminalScreen: View {
    let client: PurrClient; let sessionId: String
    @Environment(\.dismiss) var dismiss
    @State private var loading = true
    @State private var failed: String?
    var url: URL {
        var c = URLComponents(url: client.base, resolvingAgainstBaseURL: false)!
        c.path = "/"; c.queryItems = [URLQueryItem(name: "pair", value: client.token)]; c.fragment = "/s/\(sessionId)?view=terminal"
        return c.url!
    }
    var body: some View {
        ZStack(alignment: .topLeading) {
            Color.black.ignoresSafeArea()
            PurrWebView(url: url, reloadTick: 0, loading: $loading, failed: $failed) { _ in }.ignoresSafeArea(edges: .bottom)
            if loading { ProgressView().tint(ginger).frame(maxWidth: .infinity, maxHeight: .infinity) }
            if let f = failed { Text(f).foregroundStyle(.red).padding().frame(maxWidth: .infinity, maxHeight: .infinity) }
            Button { dismiss() } label: {
                Label("Chat", systemImage: "chevron.left").font(.headline).padding(.horizontal, 14).padding(.vertical, 8)
                    .background(.ultraThinMaterial, in: Capsule())
            }.padding(.leading, 12).padding(.top, 6)
        }
        .statusBarHidden()
    }
}
