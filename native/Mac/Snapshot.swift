import AppKit
import SwiftUI

/// `Workshop -WorkshopSnapshot <dir> -WorkshopBase http://localhost:4811` with WORKSHOP_EMAIL and WORKSHOP_PASSWORD
/// set: signs in to that Workshop (a local one with made-up data, never casbs.ola.cx), goes through the app's own
/// screens and its real calls (sends a message and waits for the answer), and draws each screen into a PNG. The
/// windows are made off screen and never shown, and the app never becomes active, so this can run while someone works
/// at the Mac (the same way as Ola's apps, apps/activist-ai/apple/Mac/Snapshot.swift).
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
      if case .designs(_, let list, _, _) = i { designs += list }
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
