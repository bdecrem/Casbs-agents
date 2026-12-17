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
    WindowGroup("The Workshop") {
      MacRoot()
        .environment(app)
        .environment(\.look, app.look)
        .preferredColorScheme(app.look.dark ? .dark : .light)
        .tint(app.look.accent)
        .frame(minWidth: 760, minHeight: 520)
        .task { await app.load() }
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

/// The site's layout (lib/views.mjs): the rail on the left, the work beside it. Outside a project the rail lists the
/// projects under a quiet "Projects" link; inside one it is that project's: its name, which opens the list to switch,
/// and its own pages (Conversation, Library, Outputs, Lab Notebook, Settings; Reporter and Reviewer have theirs).
struct MacRoot: View {
  enum Pick: Hashable { case home, new, project(String, String), web(WebRef) }
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @State private var pick: Pick
  init(start: Pick = .home) { _pick = State(initialValue: start) }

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
        rail.navigationSplitViewColumnWidth(min: 200, ideal: 232, max: 300)
      } detail: {
        detail.background(look.background)
      }
    }
  }

  var openProject: ProjectRow? {
    if case .project(let path, _) = pick { return app.projects.first { $0.path == path } }
    return nil
  }

  var rail: some View {
    VStack(alignment: .leading, spacing: 0) {
      ScrollView {
        VStack(alignment: .leading, spacing: 2) {
          Button { pick = .home } label: {
            Text("The Workshop").font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
          }
          .buttonStyle(.plain).padding(.horizontal, 12).padding(.top, 6).padding(.bottom, 18)
          if let p = openProject { inProject(p) } else { projectList }
        }
        .padding(.horizontal, 10).padding(.vertical, 12)
      }
      Rectangle().fill(look.rule).frame(height: 1)
      AccountMenu(open: { pick = .web($0) }).padding(14)
    }
    .background(look.top)
  }

  // ---- outside a project: the list (the site shows twelve, then "All N projects")
  @ViewBuilder var projectList: some View {
    // a quiet header over the list, as on the site (.rail a.all): small, soft, a faint underline; it opens the list page
    Button { pick = .home } label: {
      Text("Projects").font(WFont.sans(Size.small)).foregroundStyle(pick == .home ? look.ink : look.soft).underline(color: look.faint)
    }
    .buttonStyle(.plain).padding(.horizontal, 12).padding(.bottom, 8)
    ForEach(app.projects.prefix(12)) { p in
      row(on: false, { pick = .project(p.path, "") }) { projectLabel(p) }
    }
    if app.projects.count > 12 {
      row(on: false, { pick = .home }) { Text("All \(app.projects.count) projects") }
    }
    row(on: pick == .new, { pick = .new }) { HStack(spacing: 10) { WIcon(kind: .plus, size: 16).frame(width: 18); Text("New project") } }
  }

  func projectLabel(_ p: ProjectRow) -> some View {
    HStack(spacing: 10) {
      WIcon(kind: .type(p.type), size: 16).opacity(0.8).frame(width: 18)
      Text(p.name).lineLimit(1).truncationMode(.tail)
      Spacer(minLength: 4)
      if !p.mine { Text(p.owner).font(WFont.sans(Size.small)).foregroundStyle(look.faint).lineLimit(1) }
    }
  }

  // ---- inside a project: its name, which opens the list to switch, and its pages
  @ViewBuilder func inProject(_ p: ProjectRow) -> some View {
    Menu {
      ForEach(app.projects.prefix(12)) { q in
        Button { pick = .project(q.path, "") } label: {
          if q.path == p.path { Label(q.name, systemImage: "checkmark") } else { Text(q.mine ? q.name : "\(q.name) · \(q.owner)") }
        }
      }
      if app.projects.count > 12 { Button("All \(app.projects.count) projects") { pick = .home } }
      Divider()
      Button("New project") { pick = .new }
    } label: {
      HStack(spacing: 10) {
        WIcon(kind: .type(p.type), size: 16).opacity(0.8).frame(width: 18).foregroundStyle(look.soft)
        Text(p.name).font(WFont.sans(Size.body, .medium)).foregroundStyle(look.ink).lineLimit(1)
        Spacer(minLength: 4)
        WIcon(kind: .updown, size: 16).foregroundStyle(look.soft)
      }
      .padding(.horizontal, 12).padding(.vertical, 7).contentShape(Rectangle())
    }
    .menuStyle(.button).buttonStyle(.plain).menuIndicator(.hidden)
    .padding(.bottom, 10)
    ForEach(pages(p), id: \.0) { sub, label in
      let on: Bool = { if case .project(_, let s) = pick { return s == sub }; return false }()
      row(on: on, { pick = .project(p.path, sub) }) { Text(label) }
    }
  }

  /// a project's pages, as the site's rail lists them (lib/views.mjs rail)
  func pages(_ p: ProjectRow) -> [(String, String)] {
    let ready = app.types.first { $0.key == p.type }?.ready ?? false
    let label = app.types.first { $0.key == p.type }?.label ?? p.type
    let list: [(String, String)] = p.type == "reviewer" ? [("", "The paper"), ("/library", "Library")]
      : p.type == "reporter" ? [("", "Conversation"), ("/editions", "Editions"), ("/stories", "Stories"), ("/brief", "Brief")]
      : ready ? [("", "Conversation"), ("/library", "Library"), ("/outputs", "Outputs"), ("/decisions", "Lab Notebook")]
      : [("", label)]
    return list + [("/settings", "Settings")]
  }

  func row<L: View>(on: Bool, _ action: @escaping () -> Void, @ViewBuilder _ label: () -> L) -> some View {
    Button(action: action) {
      HStack(spacing: 0) { label(); Spacer(minLength: 0) }
        .font(WFont.sans(Size.body)).foregroundStyle(on ? look.ink : look.soft)
        .padding(.horizontal, 12).padding(.vertical, 7)
        .background(on ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 6))
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  @ViewBuilder var detail: some View {
    switch pick {
    case .home:
      ProjectsHome(openProject: { pick = .project($0, "") }, newProject: { pick = .new }, open: { pick = .web($0) })
    case .new:
      NewProjectView(started: { pick = .project($0, "") }, open: { pick = .web($0) })
    case .project(let p, ""):
      NavigationStack { ProjectScreen(path: p).background(look.background) }.id(p)
    case .project(let p, let sub):
      let label = openProject.map { pages($0).first { $0.0 == sub }?.1 ?? "" } ?? ""
      WebScreen(ref: WebRef(path: p + sub, title: label)).id(p + sub)
    case .web(let ref):
      WebScreen(ref: ref).id(ref.path)
    }
  }
}
