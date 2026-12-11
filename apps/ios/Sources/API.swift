import Foundation
import Security

// purrbot's HTTP API from the phone (Bearer = the pairing token, see pair.ts on the server).
struct SessionInfo: Decodable, Identifiable, Hashable {
    let sessionId: String
    let summary: String?
    let customTitle: String?
    let firstPrompt: String?
    let cwd: String?
    let lastModified: Double
    let tag: String?
    var id: String { sessionId }
    var title: String {
        let t = (customTitle?.isEmpty == false ? customTitle : summary?.isEmpty == false ? summary : firstPrompt) ?? "Untitled session"
        return t.replacingOccurrences(of: "\n", with: " ").trimmingCharacters(in: .whitespaces)
    }
    /// the bot a session belongs to, by the web's rule (web/src/bots.ts botKeyOf): a folder with a `<name>-oracle`
    /// segment (not an owner right under github.com) belongs to that Oracle; a worktree joins its repo (<repo>/wt/<slug>, ~/.herdr/worktrees/<repo>/<slug>,
    /// <repo>/.claude/worktrees/<slug>); any other folder is a bot of its own
    var bot: String {
        let path = cwd ?? ""
        let parts = path.split(separator: "/").map(String.init)
        // an owner folder right under github.com (nat-build-with-oracle/purrbot) is an org, not an oracle
        let isHost = { (s: String) in s.range(of: #"^[^.][^/]*\.[A-Za-z]{2,}$"#, options: .regularExpression) != nil }
        if let i = parts.indices.first(where: { i in
            parts[i].range(of: #"^[A-Za-z0-9._-]+-oracle$"#, options: .regularExpression) != nil && !(i > 0 && isHost(parts[i - 1]))
        }) { return parts[i] }
        return repoOf(path).split(separator: "/").last.map(String.init) ?? "?"
    }
    var date: Date { Date(timeIntervalSince1970: lastModified / 1000) }
}

/// the repo a session folder belongs to: a worktree's own repo, else the folder itself (web/src/bots.ts placeOf)
func repoOf(_ cwd: String) -> String {
    for pattern in [#"^.*/\.herdr/worktrees/[^/]+(?=/[^/]+)"#, #"^.*?(?=/(?:wt|\.claude/worktrees)/[^/]+)"#] {
        if let r = cwd.range(of: pattern, options: .regularExpression) { return String(cwd[r]) }
    }
    return cwd
}

struct Block: Decodable { let type: String; let text: String?; let name: String?; let input: JSONValue?; let toolUseId: String?; let isError: Bool? }
struct HistoryMessage: Decodable { let role: String; let blocks: [Block] }

enum JSONValue: Decodable, CustomStringConvertible {
    case s(String), n(Double), b(Bool), o([String: JSONValue]), a([JSONValue]), null
    init(from d: Decoder) throws {
        let c = try d.singleValueContainer()
        if c.decodeNil() { self = .null } else if let v = try? c.decode(String.self) { self = .s(v) } else if let v = try? c.decode(Double.self) { self = .n(v) }
        else if let v = try? c.decode(Bool.self) { self = .b(v) } else if let v = try? c.decode([String: JSONValue].self) { self = .o(v) } else { self = .a((try? c.decode([JSONValue].self)) ?? []) }
    }
    var description: String {
        switch self { case .s(let v): return v; case .n(let v): return String(v); case .b(let v): return String(v); case .null: return "null"
        case .a(let v): return "[" + v.map(\.description).joined(separator: ", ") + "]"
        case .o(let v): return v.map { "\($0.key): \($0.value)" }.sorted().joined(separator: "  ") }
    }
    subscript(k: String) -> JSONValue? { if case .o(let v) = self { return v[k] }; return nil }
}

/// one line of the /api/turn NDJSON stream
struct TurnEvent: Decodable {
    let type: String
    let text: String?
    let sessionId: String?
    let id: String?
    let tool: String?
    let input: JSONValue?
    let allow: Bool?
    let message: String?
    let blocks: [Block]?
    let subtype: String?
    let ms: Double?
    let hits: [JSONValue]?
}

final class PurrClient {
    let base: URL; let token: String
    init(base: URL, token: String) { self.base = base; self.token = token }
    private func req(_ path: String, method: String = "GET", body: Any? = nil) -> URLRequest {
        var r = URLRequest(url: URL(string: path, relativeTo: base)!)
        r.httpMethod = method
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        if let body { r.setValue("application/json", forHTTPHeaderField: "Content-Type"); r.httpBody = try? JSONSerialization.data(withJSONObject: body) }
        return r
    }
    private func get<T: Decodable>(_ path: String) async throws -> T {
        let (d, resp) = try await URLSession.shared.data(for: req(path))
        if let h = resp as? HTTPURLResponse, h.statusCode == 401 { throw URLError(.userAuthenticationRequired) }
        return try JSONDecoder().decode(T.self, from: d)
    }
    func sessions() async throws -> [SessionInfo] { try await get("/api/sessions?limit=300") }
    func history(_ id: String) async throws -> [HistoryMessage] { try await get("/api/sessions/\(id)") }
    func working() async throws -> [String] { try await get("/api/working") }
    /// type a message into the herdr pane that runs this session (server: sendToLive), instead of starting a turn
    func sendLive(_ id: String, _ text: String) async -> Bool {
        guard let (_, r) = try? await URLSession.shared.data(for: req("/api/sessions/\(id)/send", method: "POST", body: ["text": text])) else { return false }
        return (r as? HTTPURLResponse)?.statusCode == 200
    }
    struct MAgent: Decodable, Hashable, Identifiable { let pane: String; let status: String; let title: String; let cwd: String; let agent: String; var session: String? = nil; var id: String { pane } }
    struct Machine: Decodable, Identifiable { let label: String; let host: String; let agents: [MAgent]; let ok: Bool; var id: String { label } }
    func machines() async throws -> [Machine] { try await get("/api/machines") }
    func paneText(_ label: String, _ pane: String) async -> String {
        let p = pane.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? pane
        guard let (d, _) = try? await URLSession.shared.data(for: req("/api/machines/\(label)/pane/\(p)?lines=80")) else { return "" }
        return String(data: d, encoding: .utf8) ?? ""
    }
    struct Waiting: Decodable { let session: String? }
    func waiting() async throws -> [String] { (try await get("/api/approvals") as [Waiting]).compactMap(\.session) }
    /// the bot's own icon (as in purrbot's web app); nil when it has none (the app then draws its fallback)
    static let iconCache = NSCache<NSString, NSData>()
    func icon(key: String, folder: String) async -> Data? {
        let ck = "\(base.absoluteString)|\(key)" as NSString
        if let d = Self.iconCache.object(forKey: ck) { return d.length > 0 ? d as Data : nil }
        var c = URLComponents(); c.path = "/api/bots/icon"; c.queryItems = [URLQueryItem(name: "key", value: key), URLQueryItem(name: "folder", value: folder)]
        guard let path = c.string, let (d, r) = try? await URLSession.shared.data(for: req(path)), (r as? HTTPURLResponse)?.statusCode == 200 else {
            Self.iconCache.setObject(NSData(), forKey: ck); return nil
        }
        Self.iconCache.setObject(d as NSData, forKey: ck); return d
    }
    func approve(_ id: String, allow: Bool, always: Bool = false) async { _ = try? await URLSession.shared.data(for: req("/api/approvals/\(id)", method: "POST", body: ["allow": allow, "always": always])) }
    func stop(_ sessionId: String) async { _ = try? await URLSession.shared.data(for: req("/api/turn/stop", method: "POST", body: ["sessionId": sessionId])) }
    /// a turn, streamed: every NDJSON line as it arrives
    func turn(prompt: String, cwd: String, sessionId: String?) -> AsyncThrowingStream<TurnEvent, Error> {
        // a person typed it: purrbot files the session as the human's (server/sessions/origin.ts)
        var body: [String: Any] = ["prompt": prompt, "cwd": cwd, "origin": "human", "via": "ios"]
        if let sessionId { body["sessionId"] = sessionId }
        let r = req("/api/turn", method: "POST", body: body)
        return AsyncThrowingStream { cont in
            let task = Task {
                do {
                    let (bytes, _) = try await URLSession.shared.bytes(for: r)
                    for try await line in bytes.lines {
                        guard let d = line.data(using: .utf8), let e = try? JSONDecoder().decode(TurnEvent.self, from: d) else { continue }
                        cont.yield(e)
                    }
                    cont.finish()
                } catch { cont.finish(throwing: error) }
            }
            cont.onTermination = { _ in task.cancel() }
        }
    }
}

enum Keychain {
    // On the Mac (Catalyst) an app without a keychain-access-group entitlement gets errSecMissingEntitlement
    // (-34018) and the token was silently lost, so the native screens never appeared. There the token falls
    // back to a 0600 file in the app's own Application Support folder.
    static func set(_ v: String, _ k: String) {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: k, kSecAttrService as String: "purrbot"]
        SecItemDelete(q as CFDictionary)
        var a = q; a[kSecValueData as String] = Data(v.utf8); a[kSecAttrAccessible as String] = kSecAttrAccessibleAfterFirstUnlock
        let st = SecItemAdd(a as CFDictionary, nil)
        if st != errSecSuccess { fileSet(v, k) }
    }
    static func get(_ k: String) -> String? {
        let q: [String: Any] = [kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: k, kSecAttrService as String: "purrbot",
                                kSecReturnData as String: true, kSecMatchLimit as String: kSecMatchLimitOne]
        var out: AnyObject?
        guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let d = out as? Data else { return fileGet(k) }
        return String(data: d, encoding: .utf8)
    }
    static func delete(_ k: String) {
        SecItemDelete([kSecClass as String: kSecClassGenericPassword, kSecAttrAccount as String: k, kSecAttrService as String: "purrbot"] as CFDictionary)
        if let u = fileURL(k) { try? FileManager.default.removeItem(at: u) }
    }
    private static func fileURL(_ k: String) -> URL? {
        guard let dir = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first?.appendingPathComponent("purrbot-tokens") else { return nil }
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [.posixPermissions: 0o700])
        return dir.appendingPathComponent(k)
    }
    private static func fileSet(_ v: String, _ k: String) {
        guard let u = fileURL(k) else { return }
        try? Data(v.utf8).write(to: u, options: .atomic)
        try? FileManager.default.setAttributes([.posixPermissions: 0o600], ofItemAtPath: u.path)
    }
    private static func fileGet(_ k: String) -> String? { fileURL(k).flatMap { try? String(contentsOf: $0, encoding: .utf8) } }
}
