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
    guard WorkshopAPI.shared.base.host != "casbs.ola.cx" else { print("snapshot: only against a local Workshop (-WorkshopBase)"); exit(2) }
    let say = env["WORKSHOP_SAY"] ?? "Please propose sources for the question."
    Task { @MainActor in
      let app = Workshop()
      await app.load()
      if app.phase == .signedIn { await app.signOut() }
      shot(SignInView(), app, "signin", dir)
      if let e = await app.signIn(email: env["WORKSHOP_EMAIL"] ?? "", password: env["WORKSHOP_PASSWORD"] ?? "") { print("sign-in: \(e)"); exit(1) }
      print("signed in as \(app.user?.name ?? "?"), \(app.projects.count) projects")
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
      let conv = ConversationModel(project: p.path, cid: project.info?.conversations.first?.id)
      await conv.load()
      print("conversation \(conv.cid ?? 0): \(conv.thread?.items.count ?? 0) items")
      // the app's own send: the message, then the answer read as it grows, until it is done
      let sent = await conv.send(say)
      print("sent: \(sent) \(conv.problem ?? "")")
      for _ in 0..<60 where conv.live != nil { try? await Task.sleep(for: .milliseconds(500)) }
      await conv.load(); await project.load()
      print("after the answer: \(conv.thread?.items.count ?? 0) items; last: \(String(describing: conv.thread?.items.last).prefix(160))")
      shot(ConversationView(model: conv, project: project, open: { _ in }).background(Look.house.background), app, "conversation", dir, size: CGSize(width: 900, height: 1100))
      app.look = .light
      shot(ConversationView(model: conv, project: project, open: { _ in }).background(Look.light.background), app, "conversation-light", dir, size: CGSize(width: 900, height: 1100))
      app.look = .blueprint
      shot(ConversationView(model: conv, project: project, open: { _ in }).background(Look.blueprint.background), app, "conversation-blueprint", dir, size: CGSize(width: 900, height: 1100))
      shot(MacRoot(start: .project(p.path, "")), app, "project-rail-blueprint", dir)
      // the same screens at a phone's width, where the app's phone layout cannot be drawn on a Mac
      shot(ProjectsHome(openProject: { _ in }, newProject: {}), app, "projects-narrow-blueprint", dir, size: CGSize(width: 390, height: 700))
      app.look = .house
      shot(MacRoot(start: .project(p.path, "/library")), app, "project-rail", dir)
      shot(OverviewSheet(model: project, open: { _ in }), app, "overview", dir, size: CGSize(width: 520, height: 800))
      print("done: \(dir.path)")
      exit(0)
    }
    RunLoop.main.run()
  }

  static func shot<V: View>(_ view: V, _ app: Workshop, _ name: String, _ dir: URL, size: CGSize = CGSize(width: 1180, height: 780)) {
    let root = view.environment(app).environment(\.look, app.look).background(app.look.background)
    let host = NSHostingView(rootView: root)
    let window = NSWindow(contentRect: NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), styleMask: [.borderless], backing: .buffered, defer: false)
    window.appearance = NSAppearance(named: app.look.dark ? .darkAqua : .aqua)
    window.contentView = host
    window.isReleasedWhenClosed = false
    window.setFrame(NSRect(origin: CGPoint(x: -20_000, y: -20_000), size: size), display: false)
    for _ in 0..<15 {
      host.layoutSubtreeIfNeeded()
      RunLoop.main.run(until: Date().addingTimeInterval(0.1))
    }
    guard let rep = host.bitmapImageRepForCachingDisplay(in: host.bounds) else { return }
    host.cacheDisplay(in: host.bounds, to: rep)
    try? rep.representation(using: .png, properties: [:])?.write(to: dir.appendingPathComponent("\(name).png"))
    window.close()
  }
}
