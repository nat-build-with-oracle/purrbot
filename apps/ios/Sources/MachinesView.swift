import SwiftUI

// Every herdr machine and its agents, read-only (the agent box, white, this Mac). Tap an agent to watch its screen.
struct MachinesView: View {
    let client: PurrClient
    @State private var list: [PurrClient.Machine] = []
    @State private var loading = true
    var body: some View {
        List {
            if loading && list.isEmpty { HStack { ProgressView(); Text("Asking every machine…").foregroundStyle(.secondary) } }
            ForEach(list) { m in
                Section {
                    if m.agents.isEmpty { Text(m.ok ? "No agents" : "Not reachable").foregroundStyle(.secondary).font(.callout) }
                    ForEach(m.agents) { a in
                        NavigationLink {
                            // on this computer and running Claude: the full session page (Chat into the pane | Terminal attach)
                            if m.label == "local", let s = a.session { ChatView(client: client, title: a.title.isEmpty ? a.pane : a.title, sessionId: s, cwd: a.cwd, pane: a.pane) }
                            else { PaneScreen(client: client, machine: m.label, agent: a) }
                        } label: { AgentRow(a: a) }
                    }
                } header: {
                    HStack(spacing: 8) {
                        Image(systemName: m.label == "local" ? "laptopcomputer" : (m.label == "agent-os" ? "shippingbox.fill" : "server.rack"))
                            .foregroundStyle(m.label == "agent-os" ? ginger : .secondary)
                        Text(m.label == "local" ? "This Mac" : m.label).font(.headline).textCase(nil)
                        Spacer()
                        Text("\(m.agents.count)").font(.caption.monospacedDigit()).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle("Machines")
        .refreshable { await load() }
        .task { await load() }
    }
    func load() async { loading = true; list = (try? await client.machines()) ?? list; loading = false }
}

struct AgentRow: View {
    let a: PurrClient.MAgent
    var color: Color { a.status == "working" ? .green : a.status == "blocked" || a.status == "waiting" ? ginger : a.status == "done" ? .blue : .gray }
    var body: some View {
        HStack(spacing: 10) {
            Circle().fill(color).frame(width: 9, height: 9)
            VStack(alignment: .leading, spacing: 2) {
                Text(a.title.isEmpty ? (a.cwd as NSString).lastPathComponent : a.title).font(.body.weight(.medium)).lineLimit(1)
                Text("\(a.pane) · \(a.status) · \((a.cwd as NSString).lastPathComponent)").font(.caption).foregroundStyle(.secondary).lineLimit(1)
            }
        }
    }
}

// A pane's screen, live (read every 3 s), like watching it in herdr. Read-only.
struct PaneScreen: View {
    let client: PurrClient; let machine: String; let agent: PurrClient.MAgent
    @State private var text = ""
    var body: some View {
        ScrollViewReader { sv in
            ScrollView {
                Text(text.isEmpty ? "…" : text)
                    .font(.system(size: 12, design: .monospaced)).foregroundStyle(Color(white: 0.88))
                    .frame(maxWidth: .infinity, alignment: .leading).padding(12).textSelection(.enabled)
                Color.clear.frame(height: 1).id("end")
            }
            .background(Color(red: 0.06, green: 0.06, blue: 0.07))
            .onChange(of: text) { sv.scrollTo("end") }
        }
        .navigationTitle(agent.title.isEmpty ? agent.pane : agent.title).navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .topBarTrailing) { Text("\(machine) · \(agent.pane)").font(.caption).foregroundStyle(.secondary) } }
        .task {
            while !Task.isCancelled {
                let t = await client.paneText(machine, agent.pane)
                if !t.isEmpty { text = t.replacingOccurrences(of: "\u{1b}\\[[0-9;?]*[a-zA-Z]", with: "", options: .regularExpression) }
                try? await Task.sleep(for: .seconds(3))
            }
        }
    }
}
