import AppKit
import SwiftUI
import WebKit

/// `Workshop -WorkshopSnapshot <dir> -WorkshopBase http://localhost:4811` with WORKSHOP_EMAIL and WORKSHOP_PASSWORD
/// set: signs in to that Workshop (a local one with made-up data, never casbs.ola.cx), goes through the app's own
/// screens and its real calls (sends a message and waits for the answer), and draws each screen into a PNG. The
/// windows are made off screen and never shown, and the app never becomes active, so this can run while someone works
/// at the Mac (the same way as Ola's apps, apps/activist-ai/apple/Mac/Snapshot.swift).
/// a window off screen that takes the mouse's events as the one in front does
private final class KeyWindow: NSWindow { override var isKeyWindow: Bool { true }; override var canBecomeKey: Bool { true } }

@MainActor
enum Snapshot {
  static var outputDirectory: URL? {
    let args = CommandLine.arguments
    guard let i = args.firstIndex(of: "-WorkshopSnapshot"), i + 1 < args.count else { return nil }
    return URL(fileURLWithPath: args[i + 1])
  }

  static func run(to asked: URL) {
    NSApplication.shared.setActivationPolicy(.prohibited)
    // the app is sandboxed: the pictures go in its own temporary folder, named at the end
    let dir = FileManager.default.temporaryDirectory.appendingPathComponent(asked.lastPathComponent)
    WFont.register()
    try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
    let env = ProcessInfo.processInfo.environment
    // the system's launch picture for the iPhone (the opening's first frame), drawn from the same code as the opening
    if CommandLine.arguments.contains("-WorkshopLaunchImages") { launchImages(dir); print("done: \(dir.path)"); exit(0) }
    // made-up data (-WorkshopDemo 1 -WorkshopBase http://localhost:1): the Mac window in each look, an empty conversation
    if Demo.on { Task { @MainActor in await demo(dir); print("done: \(dir.path)"); exit(0) }; RunLoop.main.run() }
    // the looks to choose from, in each look: needs no Workshop (-WorkshopLooksOnly stops after them)
    shootLooks(Workshop(), dir)
    if CommandLine.arguments.contains("-WorkshopLooksOnly") { print("done: \(dir.path)"); exit(0) }
    guard WorkshopAPI.shared.base.host != "casbs.ola.cx" else { print("snapshot: only against a local Workshop (-WorkshopBase)"); exit(2) }
    let say = env["WORKSHOP_SAY"] ?? "Please propose sources for the question."
    Task { @MainActor in
      let app = Workshop()
      await app.load()
      if app.phase == .signedIn { await app.signOut() }
      shot(SignInView(), app, "signin", dir)
      if let e = await app.signIn(email: env["WORKSHOP_EMAIL"] ?? "", password: env["WORKSHOP_PASSWORD"] ?? "") { print("sign-in: \(e)"); exit(1) }
      print("signed in as \(app.user?.name ?? "?"), \(app.projects.count) projects")
      if CommandLine.arguments.contains("-WorkshopReporterOnly") { await reporter(app, dir); print("done: \(dir.path)"); exit(0) }
      if CommandLine.arguments.contains("-WorkshopMembersOnly") { await members(app, dir); print("done: \(dir.path)"); exit(0) }
      if CommandLine.arguments.contains("-WorkshopConversationOnly") { await conversation(app, dir); print("done: \(dir.path)"); exit(0) }
      for look in Look.names.map(\.0) {
        app.look = .named(look)
        shot(MacRoot(), app, "home-\(look)", dir)
      }
      app.look = .house
      shot(NewProjectView(started: { _ in }), app, "new", dir)
      // a look with its own icons: the list of types, and below the conversation and a project's rail
      app.look = .blueprint
      shot(NewProjectView(started: { _ in }), app, "new-blueprint", dir)
      app.look = .house
      guard let p = app.projects.first(where: { $0.type == "researcher" }) else { print("no researcher project"); exit(1) }
      let project = ProjectModel(path: p.path)
      await project.load()
      if let say = env["WORKSHOP_SAY"] {
        // the app's own send: the message, then the answer read as it grows, until it is done
        let conv = ConversationModel(project: p.path, cid: project.info?.conversations.first?.id)
        let sent = await conv.send(say)
        print("sent: \(sent) \(conv.problem ?? "")")
        for _ in 0..<60 where conv.live != nil { try? await Task.sleep(for: .milliseconds(500)) }
      }
      let big = CGSize(width: 1180, height: 900)
      await project.load()
      let latest = ConversationModel(project: p.path, cid: project.info?.conversations.first?.id)
      await latest.load()
      // the screen as the app opens it, with what it would load already there (an off-screen window runs no tasks)
      let screen = { (overview: Bool, pane: WebRef?) in ProjectScreen(path: p.path, overview: overview, pane: pane, loaded: project, conversation: latest) }
      // the whole window (Dec 18): the mark, the project's pages under it in the sidebar, the help icon; the overview shut,
      // then open from the sidebar (Overview marked), then Library beside the conversation (Library marked), in House and Night
      for look in ["house", "night"] {
        app.look = .named(look)
        let root = { (overview: Bool, pane: WebRef?) in MacRoot(start: .project(p.path), loaded: project, conversation: latest, overview: overview, pane: pane) }
        shot(root(false, nil), app, "window-\(look)-overview-closed", dir, size: big, wait: 30)
        shot(root(true, nil), app, "window-\(look)-overview-open", dir, size: big, wait: 30)
        shot(root(false, WebRef(path: "\(p.path)/library", title: "Library")), app, "window-\(look)-library-beside", dir, size: big, wait: 30)
        shot(root(false, WebRef(path: "/help/conversation", title: "What is this?")), app, "window-\(look)-help-beside", dir, size: big, wait: 30)
      }
      app.look = .house
      // the conversation with the overview shut, then open (step marks, jobs, conversations), then a page beside it
      shot(screen(false, nil), app, "researcher-overview-closed", dir, size: big, wait: 30)
      shot(screen(true, nil), app, "researcher-overview-open", dir, size: big, wait: 30)
      shot(screen(true, WebRef(path: "\(p.path)/outputs/1", title: "Output")), app, "researcher-source-beside", dir, size: big, wait: 40)
      app.look = .light
      shot(screen(true, nil), app, "researcher-light", dir, size: big, wait: 30)
      app.look = .named("dark")
      shot(screen(false, nil), app, "researcher-dark", dir, size: big, wait: 30)
      app.look = .blueprint
      shot(screen(true, nil), app, "conversation-blueprint", dir, size: big, wait: 30)
      shot(MacRoot(start: .project(p.path), loaded: project, conversation: latest), app, "sidebar-blueprint", dir)
      app.look = .house
      // the sources table and the plan card, from the first conversation's items
      let first = ConversationModel(project: p.path, cid: project.info?.conversations.last?.id)
      // the oldest conversation, with the overview open on it
      await first.load()
      shot(ProjectScreen(path: p.path, overview: true, loaded: project, conversation: first), app, "researcher-first-conversation", dir, size: big, wait: 30)
      await first.load()
      let tables = (first.thread?.items ?? []).compactMap { i -> AnyView? in
        if case .proposals(let list, let bar) = i { return AnyView(ProposalsView(list: list, bar: bar, model: first, open: { _ in })) }
        return nil
      }
      shot(ScrollView { VStack(alignment: .leading, spacing: 24) { ForEach(tables.indices, id: \.self) { tables[$0] } }.padding(24) }, app, "researcher-sources", dir, size: CGSize(width: 820, height: 560))
      shot(MacRoot(start: .project(p.path), loaded: project, conversation: latest), app, "sidebar-house", dir)

      await reporter(app, dir)
      print("done: \(dir.path)")
      exit(0)
    }
    RunLoop.main.run()
  }

  /// What check/stage.mjs has for a conversation (alone with -WorkshopConversationOnly): every kind of output, the line to
  /// an older ask, files on their way, a file saved, the draft with its thumbs, the edge of the page beside it dragged,
  /// the single parts of a new project
  /// Settings in the app's own web view, with its own coordinator (an off-screen window runs no tasks, so the view is made
  /// here): the owner of Harbour ledger (check/stage.mjs) gives it to its member and leaves it, a download is saved, and a
  /// Builder project's website goes to the browser. Prints what went wrong, or "members: all right".
  static func members(_ app: Workshop, _ dir: URL) async {
    app.look = .night
    await WebStore.sync()
    guard let ledger = app.projects.first(where: { $0.name == "Harbour ledger" }), let scores = app.projects.first(where: { $0.name == "Score reader" }) else { print("members: no such projects"); return }
    var bad: [String] = []
    let size = CGSize(width: 520, height: 1500), web = WebCoordinator(), v = WKWebView(frame: CGRect(origin: .zero, size: size), configuration: webConfig())
    v.navigationDelegate = web; v.uiDelegate = web
    let window = NSWindow(contentRect: NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false; window.contentView = v
    var sent = 0
    web.onSent = { Task { await app.pageSent(); sent += 1 } }
    let run = { (js: String) async -> String in (try? await v.evaluateJavaScript("String(\(js))")) as? String ?? "" }
    let until = { (what: String, ok: () async -> Bool) async in
      for _ in 0..<60 { if await ok() { return }; try? await Task.sleep(for: .milliseconds(200)) }
      bad.append(what)
    }
    let picture = { (name: String) async in
      if let i = try? await v.takeSnapshot(configuration: nil), let t = i.tiffRepresentation { try? NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("\(name).png")) }
    }
    web.show(WorkshopAPI.shared.url("\(ledger.path)/settings"), in: v)
    await until("Settings never came") { await run("!!document.querySelector('form[action$=\"/transfer\"]')") == "true" }
    await picture("members-settings")
    _ = await run("document.querySelector('form[action$=\"/transfer\"] button').click()")
    await until("nothing asks before the transfer") { await run("document.querySelector('dialog[open]')?.textContent.includes('Transfer Harbour ledger?')") == "true" }
    await picture("members-asks")
    _ = await run("document.querySelector('dialog[open] .button:last-child').click()")
    await until("the project was not given away") { sent == 1 && app.place(ledger.path) != ledger.path }
    let now = app.place(ledger.path) ?? "nowhere"
    print("members: \(ledger.path) is at \(now), owned by \(app.projects.first { $0.id == ledger.id }?.owner ?? "?")")
    if now != "/ada/harbour-ledger" { bad.append("the app did not follow it") }
    await picture("members-given")
    let m = ProjectModel(path: ledger.path); await m.load()
    if m.info?.project.path != now { bad.append("its old address does not answer: \(m.problem ?? "")") }
    _ = await run("document.querySelector('form[action$=\"/leave\"] button').click()")
    await until("nothing asks before leaving") { await run("!!document.querySelector('dialog[open]')") == "true" }
    _ = await run("document.querySelector('dialog[open] .button:last-child').click()")
    await until("it was not left") { sent == 2 && app.place(ledger.path) == nil }
    if app.projects.contains(where: { $0.id == ledger.id }) { bad.append("a project that was left is still in the list") }

    let s = ProjectModel(path: scores.path); await s.load()
    print("members: \(s.info?.pageList(overview: true).map(\.1).joined(separator: ", ") ?? "?")")
    if let info = s.info {
      let nav = SideNav(); nav.model = s
      let c = ConversationModel(project: scores.path, cid: info.conversations.first?.id); await c.load()
      shot(MacRoot(start: .project(scores.path), loaded: s, conversation: c, overview: false), app, "members-builder", dir, size: CGSize(width: 1180, height: 900), wait: 30)
      if info.website == nil { bad.append("no website") }
    }
    // a page the project published: Website leads to it, on its own host, and the step in the conversation links there
    if let p = app.projects.first(where: { $0.name == "Tide clock" }) {
      let t = ProjectModel(path: p.path); await t.load()
      let at = t.info?.website.map { WorkshopAPI.shared.url($0) }
      print("members: Tide clock's website is \(at?.absoluteString ?? "none"); \(t.info?.pageList(overview: true).map(\.1).joined(separator: ", ") ?? "?")")
      if at?.path.hasPrefix("/tide-clock") != true || at?.port == WorkshopAPI.shared.base.port { bad.append("the published page is not its website") }
      let c = ConversationModel(project: p.path, cid: t.info?.conversations.first?.id); await c.load()
      shot(MacRoot(start: .project(p.path), loaded: t, conversation: c, overview: false), app, "members-published", dir, size: CGSize(width: 1180, height: 900), wait: 30)
      web.show(WorkshopAPI.shared.url("\(p.path)/settings"), in: v)
      await until("Settings has no Website") { await run("[...document.querySelectorAll('h2')].some(h => h.textContent === 'Website') && !!document.querySelector('form[action$=\"/settings/page\"]')") == "true" }
      await picture("members-website-settings")
    } else { bad.append("no project with a published page") }
    for page in ["versions", "downloads"] {
      web.show(WorkshopAPI.shared.url("\(scores.path)/\(page)"), in: v)
      await until("\(page) never came") { v.url?.path.hasSuffix(page) == true && !v.isLoading }
      await picture("members-\(page)")
    }
    SavedFile.saved = nil
    _ = await run("document.querySelector('a[download]').click()")
    await until("the download was not saved") { SavedFile.saved != nil }
    if let f = SavedFile.saved { print("members: saved \(f.lastPathComponent), \((try? Data(contentsOf: f).count) ?? 0) bytes"); try? FileManager.default.removeItem(at: f) }
    window.close()
    print(bad.isEmpty ? "members: all right" : "FAILED: \(bad.joined(separator: "; "))")
  }

  static func conversation(_ app: Workshop, _ dir: URL) async {
    app.look = .night
    let open = { (path: String) async -> (ProjectModel, ConversationModel)? in
      guard let p = app.projects.first(where: { $0.path.hasSuffix(path) }) else { print("no project \(path)"); return nil }
      let m = ProjectModel(path: p.path); await m.load()
      let c = ConversationModel(project: p.path, cid: m.info?.conversations.first?.id); await c.load()
      return (m, c)
    }
    if let (p, c) = await open("/harbour-wages") {
      let items = c.thread?.items ?? []
      print("asks: \(c.thread?.asks?.text ?? "none"); items this app cannot draw: \(items.filter { $0 == .unknown }.count)")
      c.uploads = [.init(line: "wages-1891.pdf: 4.2 of 4.2 MB"), .init(line: "wages-1902.pdf: 1.6 of 12 MB"), .init(line: "notes.csv: waiting")]
      shot(ProjectScreen(path: p.path, overview: false, loaded: p, conversation: c), app, "conversation-end", dir, size: CGSize(width: 1180, height: 1000), wait: 20)
      c.uploads = []
      let made = items.compactMap { i -> Made? in if case .made(let m) = i { return m }; return nil }
      shot(VStack(alignment: .leading, spacing: 24) { ForEach(made, id: \.self) { MadeView(made: $0, open: { _ in }) } }.frame(width: 680).padding(24), app, "conversation-outputs", dir, size: CGSize(width: 728, height: 1900), wait: 20)
      if let m = made.first(where: { $0.comparison != nil }) {
        shot(MadeView(made: m, open: { _ in }).frame(width: 400).padding(24), app, "conversation-comparison-narrow", dir, size: CGSize(width: 448, height: 1000), wait: 10)
      }
      if let at = made.first(where: { $0.download != nil })?.download {
        do {
          let f = try await WorkshopAPI.shared.download(at)
          print("saved \(f.lastPathComponent), \((try? Data(contentsOf: f).count) ?? 0) bytes, in \(f.deletingLastPathComponent().lastPathComponent)")
          try? FileManager.default.removeItem(at: f)
        } catch { print("not saved: \(error.localizedDescription)") }
      }
      // two files added by the app's own code, and every line it shows on the way
      let files = [("pay-a.csv", 1_900_000), ("pay-b.csv", 40)].map { name, size -> URL in
        let u = FileManager.default.temporaryDirectory.appendingPathComponent(name)
        try? Data(("year,pay\n" + String(repeating: "1891,21\n", count: size / 8)).utf8).write(to: u)
        return u
      }
      let adding = Task { await c.upload(files) }
      var seen: [String] = []
      while !adding.isCancelled {
        let now = c.uploads.map(\.line).joined(separator: " | ")
        if now != seen.last ?? "" { seen.append(now) }
        if now.isEmpty, seen.count > 1 { break }
        if c.uploads.contains(where: \.failed) { break }
        try? await Task.sleep(for: .milliseconds(2))
      }
      await adding.value
      print("adding files:\n  " + seen.joined(separator: "\n  "))
      files.forEach { try? FileManager.default.removeItem(at: $0) }
      await drag(app, p, c)
    }
    if let (_, c) = await open("/draft-ready"), case .draft(let d)? = c.thread?.items.last(where: { if case .draft = $0 { return true }; return false }) { await draft(d, dir) } else { print("no draft") }
    if let (_, c) = await open("/schedule-and-sources-waiting") {
      let lists = (c.thread?.items ?? []).compactMap { i -> [Proposal]? in if case .proposals(let l, _) = i { return l }; return nil }.flatMap { $0 }
      print("exact: \(lists.compactMap(\.query).joined(separator: " | "))")
    }
    shot(NewProjectView(started: { _ in }), app, "conversation-new", dir, size: CGSize(width: 900, height: 900))
  }

  /// the draft drawn live, off screen: a picture, and the wheel, which must know when it is at the top or the end
  static func draft(_ d: Draft, _ dir: URL) async {
    await WebStore.sync()
    let keeper = LiveEmailKeeper(), size = CGSize(width: 680, height: 560)
    let v = EmailWebView(frame: CGRect(origin: .zero, size: size), configuration: keeper.config())
    let window = NSWindow(contentRect: NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.contentView = v
    window.orderBack(nil) // in the window list, still off every screen: WebKit scrolls nothing in a window that is not
    #if DEBUG
    // WebKit scrolls nothing it takes for hidden, and a window off every screen is hidden to it
    let look = Selector(("_setWindowOcclusionDetectionEnabled:"))
    if v.responds(to: look) { v.perform(look, with: nil) }
    #endif
    keeper.make(v, "\(d.email)?v=\(d.version)")
    try? await Task.sleep(for: .seconds(3))
    let picture = { (name: String) async in
      if let i = try? await v.takeSnapshot(configuration: nil), let t = i.tiffRepresentation { try? NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("\(name).png")) }
    }
    await picture("draft-top")
    print("draft: at its top \(v.atTop), at its end \(v.atEnd)")
    // one turn of the wheel at a time, until the newsletter says it has moved: how many it took is the machine's doing
    let wheel = { (y: Int32, there: () -> Bool) async -> Int in
      for n in 1...100 {
        if let e = CGEvent(scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 1, wheel1: y, wheel2: 0, wheel3: 0), let n = NSEvent(cgEvent: e) { v.scrollWheel(with: n) }
        try? await Task.sleep(for: .milliseconds(80))
        if there() { return n }
      }
      return 0
    }
    let left = await wheel(-20) { !v.atTop }
    await picture("draft-scrolled")
    let end = await wheel(-300) { v.atEnd }
    let back = await wheel(300) { v.atTop }
    print("  turns of the wheel (0: never) until it left its top \(left), reached its end \(end), came back to its top \(back)")
    window.contentView = nil; window.close()
  }

  /// the edge between the conversation and the page beside it, dragged 120 points to the left with the mouse's events
  static func drag(_ app: Workshop, _ p: ProjectModel, _ c: ConversationModel) async {
    let kept = { UserDefaults.standard.double(forKey: "paneWidth") }
    UserDefaults.standard.removeObject(forKey: "paneWidth")
    let size = CGSize(width: 1100, height: 700)
    let root = ProjectScreen(path: p.path, overview: false, pane: WebRef(path: "\(p.path)/library", title: "Library"), loaded: p, conversation: c)
      .environment(app).environment(\.look, app.look)
    let window = KeyWindow(contentRect: NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.isReleasedWhenClosed = false
    window.contentView = NSHostingView(rootView: root)
    window.orderBack(nil)
    let run = { (s: Double) async in _ = try? await Task.sleep(for: .seconds(s)) }
    await run(1)
    let send = { (type: NSEvent.EventType, x: CGFloat) async in
      if let e = NSEvent.mouseEvent(with: type, location: NSPoint(x: x, y: 300), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 1, pressure: 1) { window.sendEvent(e) }
      await run(0.05)
    }
    let edge = (size.width - 1) / 2
let under = [-4, 0, 4].map { d in window.contentView?.hitTest(NSPoint(x: edge + CGFloat(d), y: 300)).map { String(describing: Swift.type(of: $0)) } ?? "nothing" }
    print("under the edge, 4 to its left, on it, 4 to its right: \(under.map { String($0.prefix(24)) }.joined(separator: ", "))")
    await send(.leftMouseDown, edge)
    for k in 1...6 { await send(.leftMouseDragged, edge - CGFloat(k) * 20) }
    await send(.leftMouseUp, edge - 120)
    await run(0.3)
    print("the edge: \(Int(edge)) wide, dragged 120 to the left: \(Int(kept()))")
    if let e = NSEvent.mouseEvent(with: .leftMouseDown, location: NSPoint(x: edge - 120, y: 300), modifierFlags: [], timestamp: ProcessInfo.processInfo.systemUptime, windowNumber: window.windowNumber, context: nil, eventNumber: 0, clickCount: 2, pressure: 1) { window.sendEvent(e) }
    await run(0.3)
    print("  a double click puts it back: \(Int(kept()))")
    UserDefaults.standard.removeObject(forKey: "paneWidth")
    window.close()
  }

  /// Reporter's conversation, its designs and its sources (alone with -WorkshopReporterOnly)
  static func reporter(_ app: Workshop, _ dir: URL) async {
    // Reporter: the designs where they were made, the searches to approve, then Approve and Decline from the app
    guard let r = app.projects.first(where: { $0.type == "reporter" }) else { print("no reporter project"); exit(1) }
    let rp = ProjectModel(path: r.path)
    await rp.load()
    let big = CGSize(width: 1180, height: 900)
    let rc = ConversationModel(project: r.path, cid: rp.info?.conversations.first?.id)
    await rc.load()
    var designs: [Design] = []
    var searches: [Proposal] = []
    for i in rc.thread?.items ?? [] {
      if case .designs(_, let list, _, _, _) = i { designs += list }
      if case .proposals(let list, _) = i { searches += list }
    }
    print("reporter: \(designs.count) designs (in force: \(designs.first { $0.chosen }?.name ?? "none")), \(searches.count) searches")
    // the pictures the conversation shows of the emails: off screen no .task runs, so they are white in the screens below
    for d in designs {
      guard let i = await DesignShots.shared.image(d.email, width: 600, height: 880), let t = i.tiffRepresentation else { print("no picture of \(d.name)"); continue }
      try? NSBitmapImageRep(data: t)?.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("email-\(d.name).png"))
    }
    shot(ProjectScreen(path: r.path, loaded: rp, conversation: rc), app, "reporter-conversation", dir, size: big, wait: 30)
    shot(VStack(alignment: .leading) { DesignsView(list: designs, current: true, pick: "", choose: { _ in }, open: { _ in }) }.frame(width: 720).padding(24), app, "reporter-designs", dir, size: CGSize(width: 768, height: 720))
    shot(VStack(alignment: .leading) { DesignsView(list: designs, current: true, pick: "", choose: { _ in }, open: { _ in }) }.frame(width: 420).padding(24), app, "reporter-designs-narrow", dir, size: CGSize(width: 468, height: 720))
    let searchView = { (list: [Proposal]) in VStack(alignment: .leading) { ProposalsView(list: list, bar: SourcesBar(ready: 0), model: rc, open: { _ in }) }.frame(width: 640).padding(24) }
    shot(searchView(searches), app, "reporter-searches", dir, size: CGSize(width: 688, height: 560))
    let waiting = searches.filter { $0.status == "proposed" }
    if waiting.count >= 2 {
      await rc.decide(waiting[0], approve: true)
      await rc.decide(waiting[1], approve: false)
      var after: [Proposal] = []
      for i in rc.thread?.items ?? [] { if case .proposals(let list, _) = i { after += list } }
      for x in after { print("search \(x.id) \(x.label ?? x.title): \(x.status); \(x.decided ?? "")") }
      shot(searchView(after), app, "reporter-searches-decided", dir, size: CGSize(width: 688, height: 560))
    }
  }

  /// LaunchScene in iOS/Assets.xcassets: a phone's (440 x 960 points, more than the largest iPhone, at 2x and 3x) and an
  /// iPad's (1100 x 1400 at 2x); the system shows it centred, unscaled, so its middle is the screen's, as the opening's
  static func launchImages(_ dir: URL) {
    for (name, size, scale) in [("launch-phone@2x", CGSize(width: 440, height: 960), 2.0), ("launch-phone@3x", CGSize(width: 440, height: 960), 3.0),
                                ("launch-pad@2x", CGSize(width: 1100, height: 1400), 2.0)] {
      let r = ImageRenderer(content: LaunchPicture(size: size))
      r.scale = scale
      guard let cg = r.cgImage else { continue }
      let rep = NSBitmapImageRep(cgImage: cg)
      try? rep.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("\(name).png"))
    }
  }

  static func demo(_ dir: URL) async {
    let app = Workshop()
    let p = ProjectModel(path: "/bea/birds")
    await p.load()
    let c = ConversationModel(project: "/bea/birds", cid: nil)
    for key in Look.names.map(\.0) {
      app.look = .named(key)
      shot(MacRoot(start: .project("/bea/birds"), loaded: p, conversation: c), app, "mac-\(key)", dir, wait: 20)
    }
    let r = ProjectModel(path: "/bea/sleep")
    await r.load()
    let rc = ConversationModel(project: "/bea/sleep", cid: 1)
    await rc.load()
    app.look = .night
    shot(MacRoot(start: .project("/bea/sleep"), loaded: r, conversation: rc), app, "mac-chat-night", dir, wait: 40)
    shootLooks(app, dir)
  }

  /// the Settings window's Look section with each look on (the Mac's width: four across), then the tiles at an
  /// iPhone SE's width (two by two), "looks-<key>" and "looks-narrow-<key>"
  static func shootLooks(_ app: Workshop, _ dir: URL) {
    let was = app.look
    for key in Look.names.map(\.0) {
      app.look = .named(key)
      shot(LookSettings(), app, "looks-\(key)", dir, size: CGSize(width: TileGrid.width(for: Look.names.count) + 48, height: 250), wait: 5)
      shot(VStack(alignment: .leading, spacing: 24) {
        Text("Look").font(WFont.sans(Size.heading + 5, .semibold)).foregroundStyle(app.look.ink)
        LookChooser()
      }.padding(.horizontal, 20).padding(.vertical, 16).frame(width: 375, alignment: .topLeading), app, "looks-narrow-\(key)", dir, size: CGSize(width: 375, height: 430), wait: 5)
    }
    app.look = was
  }

  static func shot<V: View>(_ view: V, _ app: Workshop, _ name: String, _ dir: URL, size: CGSize = CGSize(width: 1180, height: 780), wait: Int = 15) {
    let root = view.environment(app).environment(\.look, app.look).background(app.look.background)
    let host = NSHostingView(rootView: root)
    let window = NSWindow(contentRect: NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.appearance = NSAppearance(named: app.look.dark ? .darkAqua : .aqua)
    window.contentView = host
    window.isReleasedWhenClosed = false
    window.setFrame(NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), display: false)
    for _ in 0..<wait {
      host.layoutSubtreeIfNeeded()
      RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    }
    guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
    host.cacheDisplay(in: host.bounds, to: rep)
    try? rep.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("\(name).png"))
    window.close()
  }
}
