import SwiftUI
import Observation

/// Who is signed in, their projects and their look: the app's one source of truth, filled from /api/me.
@MainActor @Observable
final class Workshop {
  enum Phase: Equatable { case loading, signedOut, signedIn, unreachable(String) }
  var phase: Phase = .loading
  var me: Me?
  var look: Look = .named(Workshop.startLook) { didSet { WFont.use(look) } }
  var problem: String?

  let api = WorkshopAPI.shared

  /// Night became the apps' look (Bart, Dec 17, 2026). Once, on the first launch of a build that has it, the device is
  /// moved to Night whatever it had (and the account with it, once signed in); after that the person's own choice holds.
  static let nightMoveKey = "look.movedToNight"
  /// a look this server does not know yet (an older server refuses "night"): kept on the device, and the account's look
  /// is not taken over it until a look the server knows is chosen
  static let localLookKey = "look.localOnly"
  static var startLook: String {
    let d = UserDefaults.standard
    if !d.bool(forKey: nightMoveKey) { return Look.defaultKey }
    return d.string(forKey: "look") ?? Look.defaultKey
  }

  init() {
    WFont.use(look)
    if Demo.on { apply(Demo.me) }
  }

  /// What the device remembers of the last answer from /api/me, so the list is there before the site has answered; the
  /// answer that comes next replaces it. Called once the app's first frame is up, never from init: a list that exists
  /// from the very first frame, before the window is on the screen, opened every project as a blank page with no way
  /// back (builds 6 to 8 on a restart; Bart, Dec 18: "the app freezes on startup"; tools/launch-check.sh, case 4).
  func remember() {
    guard !Demo.on, me == nil, let data = UserDefaults.standard.data(forKey: Self.meCache),
          let m = try? JSONDecoder().decode(Me.self, from: data), m.signedIn else { return }
    apply(m, cached: true)
  }
  static let meCache = "me.cache"

  var projects: [ProjectRow] { me?.projects ?? [] }
  /// when this person last opened each project on this device (path: seconds), kept per person under "recent.<handle>".
  /// /api/me says nothing about when a project was last used, so the list is ordered by this device's memory, and the
  /// projects never opened here follow in the order the site gives them.
  private(set) var recent: [String: Double] = [:]
  private var recentFor = ""

  /// the projects, the most recently opened on this device first
  var orderedProjects: [ProjectRow] {
    projects.enumerated().sorted { a, b in
      switch (recent[a.element.path], recent[b.element.path]) {
      case let (x?, y?): return x > y
      case (.some, nil): return true
      case (nil, .some): return false
      default: return a.offset < b.offset
      }
    }.map(\.element)
  }

  /// the project this person was last in on this device, when it is still one of theirs
  var lastProject: String? {
    let have = Set(projects.map(\.path))
    return recent.filter { have.contains($0.key) }.max { $0.value < $1.value }?.key
  }

  /// where a project is now that was listed at another address: renamed, or given to a new owner (its address is under its
  /// owner's name); nil: it is not this person's any more (they left it, were removed, or it was deleted)
  private var moved: [String: String?] = [:]
  /// the address a project has now, or nil when it is gone from the list
  func place(_ path: String) -> String? {
    var at = path
    while let to = moved[at] {
      guard let to else { return nil }
      at = to
    }
    return at
  }
  private func follow(_ was: [ProjectRow], _ now: [ProjectRow]) {
    let at = Dictionary(now.map { ($0.id, $0.path) }, uniquingKeysWith: { a, _ in a })
    for p in was where at[p.id] != p.path {
      moved.updateValue(at[p.id], forKey: p.path)
      if let to = at[p.id], let when = recent.removeValue(forKey: p.path) {
        recent[to] = when
        UserDefaults.standard.set(recent, forKey: "recent.\(recentFor)")
      }
    }
    // an address in the list leads nowhere else (so following one always ends)
    for p in now where moved[p.path] != nil { moved.removeValue(forKey: p.path) }
  }

  /// a form was sent on one of the site's pages in the app: a new name, owner or member, a project left or deleted, a new
  /// password (which comes with a new session, so its cookie is taken over first)
  func pageSent() async {
    await WebStore.pull()
    await load()
  }

  /// a project was opened: it goes to the top of the list, and the app opens it next time
  func opened(_ path: String) {
    guard let h = user?.handle else { return }
    recent[path] = Date().timeIntervalSince1970
    UserDefaults.standard.set(recent, forKey: "recent.\(h)")
  }
  var types: [ProjectType] { me?.types ?? [] }
  var user: Me.User? { me?.user }

  /// Asks the site who this is, one question at a time. On a first launch the app asked twice at once, each answer came
  /// with a form token and a cookie of its own, and the app could keep the token of one and the cookie of the other: the
  /// site then refused the sign-in with the right password, every time (found Dec 21 by tools/reporter-on-mini.sh).
  @ObservationIgnored private var asking: Task<Void, Never>?
  func load() async {
    while let a = asking { await a.value }
    let a = Task { await ask(); asking = nil }      // cleared inside, so whoever waited finds it gone
    asking = a
    await a.value
  }

  private func ask() async {
    if Demo.on { return }
    do {
      let (m, data) = try await api.getWithData("/api/me", as: Me.self)
      apply(m)
      if m.signedIn { UserDefaults.standard.set(data, forKey: Self.meCache) } else { UserDefaults.standard.removeObject(forKey: Self.meCache) }
    } catch {
      if case WorkshopAPI.Failure.signedOut = error { phase = .signedOut; return }
      phase = me == nil ? .unreachable(error.localizedDescription) : phase
      problem = error.localizedDescription
    }
  }

  private func apply(_ m: Me, cached: Bool = false) {
    if let had = me, m.signedIn, had.user?.email == m.user?.email { follow(had.projects ?? [], m.projects ?? []) }
    me = m
    if !cached { api.csrf = m.csrf }
    if let u = m.user {
      let d = UserDefaults.standard
      if cached || Demo.on {
        // the device's own look stands until the server has answered
      } else if !d.bool(forKey: Self.nightMoveKey) {
        // the one move to Night: the device and the account (a server that does not know Night keeps it on the device)
        d.set(true, forKey: Self.nightMoveKey)
        Task { await setLook(Look.defaultKey) }
      } else if d.string(forKey: Self.localLookKey) == nil, lookOnItsWay == 0 {
        setLookLocally(u.look)
      }
      if u.handle != recentFor { recentFor = u.handle; recent = d.dictionary(forKey: "recent.\(u.handle)") as? [String: Double] ?? [:] }
    }
    phase = m.signedIn ? .signedIn : .signedOut
  }

  /// the site's own sign-in form; the session cookie it sets is the app's session from then on
  func signIn(email: String, password: String) async -> String? {
    do {
      await load()      // a form token that goes with the cookie kept now, and no older answer still on its way
      if case .unreachable(let why) = phase { return why }
      let (data, resp) = try await api.post("/signin", [("email", email), ("password", password), ("next", "")], json: false)
      if resp.url?.path == "/signin" || resp.statusCode >= 400 {
        let said = WorkshopAPI.firstErrorOnForm(String(data: data, encoding: .utf8) ?? "")
        return said.isEmpty ? "That email and password do not match an account. Check both and try again." : said
      }
      await load()
      return phase == .signedIn ? nil : "Signing in did not work. Try again."
    } catch {
      if case WorkshopAPI.Failure.server(let code, _) = error, code == 401 || code == 429 {
        return code == 429 ? "Too many wrong tries. Wait ten minutes, then try again." : "That email and password do not match an account. Check both and try again."
      }
      return error.localizedDescription
    }
  }

  func signOut() async {
    _ = try? await api.post("/signout", [], json: false)
    api.forgetCookies()
    await WebStore.forget()
    UserDefaults.standard.removeObject(forKey: Self.meCache)
    me = nil
    phase = .loading
    await load()
  }

  /// a new project of a type; answers its address
  func newProject(type: String, name: String) async -> Result<String, Error> {
    do {
      let (_, resp) = try await api.post("/new", [("type", type), ("name", name)], json: false)
      await load()
      guard let path = resp.url?.path, path != "/new" else { return .failure(WorkshopAPI.Failure.server(422, "Give the project a name.")) }
      return .success(path)
    } catch { return .failure(error) }
  }

  /// a look chosen here is on its way to the site: an answer from /api/me that was asked before it landed still carries
  /// the old look, and must not put it back
  private var lookOnItsWay = 0

  func setLook(_ key: String) async {
    setLookLocally(key)
    if Demo.on { return }
    lookOnItsWay += 1
    defer { lookOnItsWay -= 1 }
    do {
      _ = try await api.post("/look", [("look", key)])
      UserDefaults.standard.removeObject(forKey: Self.localLookKey)
    } catch WorkshopAPI.Failure.server(let code, _) where code == 400 {
      // this server does not know the look (Night, before the site had it): it stays on this device
      UserDefaults.standard.set(key, forKey: Self.localLookKey)
    } catch {}
  }
  private func setLookLocally(_ key: String) {
    let l = Look.named(key)
    if l != look { look = l }
    UserDefaults.standard.set(key, forKey: "look")
  }
}

extension WorkshopAPI {
  /// the error the site's sign-in form shows
  static func firstErrorOnForm(_ html: String) -> String {
    for marker in ["class=\"form-error\"", "class=\"field-error\"", "role=\"alert\""] {
      guard let m = html.range(of: marker), let gt = html.range(of: ">", range: m.upperBound..<html.endIndex),
            let end = html.range(of: "</", range: gt.upperBound..<html.endIndex) else { continue }
      let s = String(html[gt.upperBound..<end.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines).unescapedHTML
      if !s.isEmpty { return s }
    }
    return ""
  }
}

/// One project as the app shows it: its conversations, question and plan, jobs and pages.
@MainActor @Observable
final class ProjectModel {
  /// changes when the project is renamed or given to a new owner while it is open
  var path: String
  var info: ProjectInfo?
  var problem: String?
  init(path: String) { self.path = path }

  func load() async {
    do { info = try await WorkshopAPI.shared.get("/api/p\(path)", as: ProjectInfo.self); problem = nil }
    catch { problem = error.localizedDescription }
  }

  /// a new conversation; answers its number
  func newConversation() async -> Int? {
    guard let (_, resp) = try? await WorkshopAPI.shared.post("\(path)/chat", [], json: false),
          let last = resp.url?.pathComponents.last, let n = Int(last) else { return nil }
    await load()
    return n
  }
}

/// One conversation: what was said, the answer being written, and sending.
@MainActor @Observable
final class ConversationModel {
  var project: String
  var cid: Int?
  var thread: ChatThread?
  var live: Live?
  var sending = false
  var problem: String?
  var notice: String?
  /// what is in the box to write in: kept here, so the overview's "Talk about this" can put words in it
  var draft = ""
  /// counts up when something asks for the box to be focused
  var focusAsked = 0
  /// the files being added, a line each: how far it has got, or what stopped it
  struct Upload: Hashable { var line: String; var failed = false }
  var uploads: [Upload] = []
  private var polling = false
  private var watching = false

  init(project: String, cid: Int?) { self.project = project; self.cid = cid }

  var answering: Bool { live != nil }

  func load() async {
    guard let cid else { thread = nil; live = nil; return }
    do {
      let t = try await WorkshopAPI.shared.get("/api/p\(project)/chat/\(cid)", as: ChatThread.self)
      thread = t
      live = t.live
      problem = nil
      if live != nil { poll() } else { watch() }
    } catch { problem = error.localizedDescription }
  }

  /// while a job runs (a search for stories, collecting, a paper search) the conversation is looked at every few seconds:
  /// its line keeps up, and when the job ends the assistant reports, and that answer is read as it grows. A job that ends
  /// with nothing to report is let go after a few looks (the site's data-watch). It stops when the conversation is closed.
  func watch() {
    guard !watching, let t = thread, t.working != nil || t.watch == true else { return }
    watching = true
    let at = cid
    Task { [weak self] in
      var quiet = 0
      while quiet < 5 {
        try? await Task.sleep(for: .seconds(3))
        guard let self, let runs = await self.look(at, last: quiet == 4) else { break }
        quiet = runs ? 0 : quiet + 1
      }
      self?.watching = false
    }
  }
  /// one look: whether a job still runs, or nil when there is nothing left to watch for here
  private func look(_ at: Int?, last: Bool) async -> Bool? {
    guard let cid, cid == at, live == nil else { return nil }
    guard let t = try? await WorkshopAPI.shared.get("/api/p\(project)/chat/\(cid)", as: ChatThread.self) else { return true }
    guard self.cid == at, live == nil else { return nil }
    let runs = t.working != nil || t.watch == true
    if let now = t.live { thread = t; live = now; poll(); return nil }
    if t.items.count != thread?.items.count { thread = t; if !runs { return nil } }
    // the last count stays until the assistant speaks: between the two the page must not look finished
    if runs || last { thread?.working = t.working }
    return runs
  }

  /// the person's message: the site starts the answer and answers at once; the answer is then read as it grows
  func send(_ text: String) async -> Bool {
    let words = text.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !words.isEmpty, !sending else { return false }
    sending = true
    defer { sending = false }
    uploads = []
    do {
      let path = cid.map { "\(project)/chat/\($0)/send" } ?? "\(project)/send"
      let (data, _) = try await WorkshopAPI.shared.post(path, [("text", words)])
      if let next = WorkshopAPI.nextURL(data), let n = Self.conversationNumber(next) { cid = n }
      live = Live(by: "you", parts: [])
      await load()
      await refreshNotice()
      poll()
      return true
    } catch { problem = error.localizedDescription; return false }
  }

  /// what the site would say after the send ("I am still answering ...") comes as the next page's flash; the
  /// conversation's own state shows it here, so the app reads the thread instead
  private func refreshNotice() async { notice = nil }

  func poll() {
    guard !polling else { return }
    polling = true
    Task {
      defer { polling = false }
      while let cid {
        try? await Task.sleep(for: .milliseconds(900))
        guard let t = try? await WorkshopAPI.shared.get("/api/p\(project)/chat/\(cid)", as: ChatThread.self) else { continue }
        if t.live == nil {
          thread = t; live = nil
          watch()
          return
        }
        live = t.live
        if t.items.count != thread?.items.count { thread = t }
      }
    }
  }

  /// files added from the conversation: sent in parts of 800 KB, then taken in; the assistant then reports on them
  func upload(_ files: [URL]) async {
    guard !files.isEmpty else { return }
    sending = true
    defer { sending = false }
    let api = WorkshopAPI.shared
    let mb = { (n: Int) -> String in let m = Double(n) / 1_048_576; return m < 10 ? String(format: "%.1f", m) : String(Int(m.rounded())) }
    uploads = files.map { Upload(line: "\($0.lastPathComponent): waiting") }
    problem = nil
    var now = 0
    do {
      var ids: [String] = []
      for (n, f) in files.enumerated() {
        now = n
        let open = f.startAccessingSecurityScopedResource()
        defer { if open { f.stopAccessingSecurityScopedResource() } }
        let bytes = try Data(contentsOf: f)
        let (begun, _) = try await api.post("\(project)/uploads", [("name", f.lastPathComponent), ("size", String(bytes.count))])
        guard let id = (try? JSONSerialization.jsonObject(with: begun) as? [String: Any])?["id"] as? String else { throw WorkshopAPI.Failure.server(500, "The upload could not start.") }
        var at = 0
        while at < bytes.count {
          uploads[n].line = "\(f.lastPathComponent): \(mb(at)) of \(mb(bytes.count)) MB"
          let end = min(at + 800 * 1024, bytes.count)
          _ = try await api.postPart("\(project)/uploads/\(id)/part?offset=\(at)", bytes.subdata(in: at..<end))
          at = end
        }
        uploads[n].line = "\(f.lastPathComponent): \(mb(bytes.count)) of \(mb(bytes.count)) MB"
        ids.append(id)
      }
      uploads.append(Upload(line: "Taking the files in…"))
      now = files.count
      let done = cid.map { "\(project)/chat/\($0)/uploads/done" } ?? "\(project)/uploads/done-chat"
      let (data, _) = try await api.post(done, [("ids", ids.joined(separator: ","))])
      if let next = WorkshopAPI.nextURL(data), let n = Self.conversationNumber(next) { cid = n }
      await load()
      uploads = []
      poll()
    } catch {
      uploads[now] = Upload(line: now < files.count ? "\(files[now].lastPathComponent): \(error.localizedDescription)" : error.localizedDescription, failed: true)
    }
  }

  /// approve the sources ticked in a table, together (the site's table form); a newsletter's go to /searches
  func approve(_ ids: [Int], stories: Bool = false) async {
    guard let cid, !ids.isEmpty else { return }
    do {
      try await WorkshopAPI.shared.post("\(project)/chat/\(cid)/\(stories ? "searches" : "sources")", ids.map { ("s\($0)", "1") }, json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// Decline under a table: every source still open in it
  func declineAll(_ ids: [Int], stories: Bool = false) async {
    guard let cid, !ids.isEmpty else { return }
    do {
      try await WorkshopAPI.shared.post("\(project)/chat/\(cid)/\(stories ? "searches" : "sources")", [("act", "decline"), ("all", ids.map(String.init).joined(separator: ","))], json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// approve or decline one proposal where the page posts it (a schedule takes this device's time zone): a source or paper search under /sources/<id>, a story
  /// search (Reporter) under /searches/<id>; older servers send no address, so the source route is used
  func decide(_ p: Proposal, approve: Bool) async {
    let at = p.decide ?? "\(project)/sources/\(p.id)"
    do {
      try await WorkshopAPI.shared.post("\(at)/\(approve ? "approve" : "decline")", approve ? [("tz", TimeZone.current.identifier)] : [], json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// the ticked sites of a list of addresses, approved together
  func approveSites(_ p: Proposal, _ sites: [Proposal.Site]) async {
    guard let at = p.decideSites, !sites.isEmpty else { return }
    do {
      try await WorkshopAPI.shared.post(at, sites.map { ($0.field, $0.origin) }, json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// a key for a service, typed in the app and saved on the site's form (/keys/<id>); the page never shows it again
  func saveKey(_ p: Proposal, _ key: String) async {
    do {
      try await WorkshopAPI.shared.post("\(project)/keys/\(p.id)", [("key", key)], json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// "Start from this one": the design the newsletter starts from (Reporter)
  func choose(_ d: Design) async {
    do {
      try await WorkshopAPI.shared.post(d.choose, [], json: false)
      await load()
    } catch { problem = error.localizedDescription }
  }

  /// words for the box (the overview's "Talk about this", "Ask for a change"): what is there stays, the words go after
  /// it on a new line, as the site's script does
  func say(_ words: String) {
    let had = draft.trimmingCharacters(in: .whitespacesAndNewlines)
    draft = had.isEmpty ? words + " " : had + "\n" + words + " "
    focusAsked += 1
  }

  /// approve the plan; the work goes on by itself from here, so the answer starts
  func signPlan() async {
    guard let cid else { return }
    do {
      try await WorkshopAPI.shared.post("\(project)/plan/sign", [("back", "\(project)/chat/\(cid)")])
      await load()
      poll()
    } catch { problem = error.localizedDescription }
  }

  static func conversationNumber(_ url: String) -> Int? {
    guard let r = url.range(of: "/chat/") else { return nil }
    return Int(url[r.upperBound...].prefix(while: \.isNumber))
  }
}
