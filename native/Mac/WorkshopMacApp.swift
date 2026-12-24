import SwiftUI

@main
enum Entry {
  @MainActor static func main() {
    if let dir = Snapshot.outputDirectory { Snapshot.run(to: dir) } else { WorkshopMacApp.main() }
  }
}

struct WorkshopMacApp: App {
  @State private var app = Workshop()
  init() { WFont.register() }
  var body: some Scene {
    WindowGroup("Workshop") {
      MacRoot()
        .environment(app)
        .environment(\.look, app.look)
        .preferredColorScheme(app.look.dark ? .dark : .light)
        .tint(app.look.accent)
        // Night's text is set a touch tight, as the mockup's body (-0.005em of 17)
        .tracking(app.look.key == "night" ? -0.085 : 0)
        .frame(minWidth: 760, minHeight: 520)
        .task {
          try? await Task.sleep(for: .milliseconds(50))
          app.remember()
          await app.load()
        }
    }
    .defaultSize(width: 1180, height: 780)
    .commands { CommandGroup(replacing: .newItem) {} }
    // ⌘, : the looks (LookChooser.swift)
    Settings {
      LookSettings()
        .environment(app)
        .environment(\.look, app.look)
        .preferredColorScheme(app.look.dark ? .dark : .light)
        .tint(app.look.accent)
    }
  }
}

/// The iPhone's navigation with more room (Bart, Dec 17): a sidebar of projects that is always there (the same list:
/// the title, the projects most recently opened first, a search and a new project at the bottom, the person's menu
/// under it), and the open project beside it. No page to pick a project first: the app opens on the last project, or
/// on the first in the list when none was opened on this Mac, or on a new project when there are none. The open
/// project's pages (Overview first where it has one) hang under it in the sidebar, as on the site's rail (Bart, Dec 18),
/// and open beside the conversation (`SideNav`).
struct MacRoot: View {
  enum Pick: Hashable { case new, project(String), web(WebRef) }
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  /// nil until the person picks something: then the last project
  @State private var pick: Pick?
  @State private var nav = SideNav()
  /// the snapshots: the project already loaded (an off-screen window runs no tasks)
  private var loaded: ProjectModel?
  private var conversation: ConversationModel?
  /// the snapshots: the overview open or shut, a page beside the conversation
  private var overview: Bool?
  private var pane: WebRef?
  init(start: Pick? = nil, loaded: ProjectModel? = nil, conversation: ConversationModel? = nil, overview: Bool? = nil, pane: WebRef? = nil) {
    _pick = State(initialValue: start)
    self.loaded = loaded
    self.conversation = conversation
    self.overview = overview
    self.pane = pane
  }

  var body: some View {
    switch app.phase {
    case .loading: ZStack { look.background; ProgressView() }
    case .signedOut: SignInView()
    case .unreachable(let why):
      VStack(spacing: 14) {
        Text(why).font(WFont.sans(Size.body)).foregroundStyle(look.soft)
        Button("Try again") { Task { await app.load() } }.buttonStyle(WButton(quiet: true, small: true))
      }.frame(maxWidth: .infinity, maxHeight: .infinity).background(look.background)
    case .signedIn:
      NavigationSplitView {
        ProjectList(current: { if case .project(let p) = shown { return app.place(p) }; return nil }(),
                    openProject: { p in if case .project(let a) = shown, app.place(a) == p { nav.ask("") } else { pick = .project(p) } },
                    newProject: { pick = .new }, open: { pick = .web($0) }, nav: nav)
          .background(look.top)
          .navigationSplitViewColumnWidth(min: 220, ideal: 260, max: 340)
      } detail: {
        detail.background(look.background)
      }
      // the open project is not theirs any more (left on its Settings page, removed, deleted): the one before it
      .onChange(of: gone) { _, yes in if yes { pick = nil } }
      // back from the browser or the mail: an invitation accepted there is a project in the list
      .onReceive(NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)) { _ in Task { await app.load() } }
    }
  }

  var gone: Bool { if case .project(let p) = pick { return app.place(p) == nil }; return false }

  /// what is open: what was picked, else the last project, else the first, else a new project
  var shown: Pick {
    if let pick { return pick }
    if let p = app.lastProject ?? app.orderedProjects.first?.path { return .project(p) }
    return .new
  }

  @ViewBuilder var detail: some View {
    switch shown {
    case .new:
      NewProjectView(started: { pick = .project($0) }, open: { pick = .web($0) })
    case .project(let p):
      NavigationStack {
        ProjectScreen(path: p, nav: nav, overview: loaded?.path == p ? overview : nil, pane: loaded?.path == p ? pane : nil,
                      loaded: loaded?.path == p ? loaded : nil, conversation: loaded?.path == p ? conversation : nil)
          .background(look.background)
      }
      .id(p)
      // what was opened stays open when the list changes under it (a new name or owner)
      .onAppear { if pick == nil { pick = .project(p) } }
    case .web(let ref):
      WebScreen(ref: ref).id(ref.path)
    }
  }
}
