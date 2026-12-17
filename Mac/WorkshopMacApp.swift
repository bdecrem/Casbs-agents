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
  }
}

/// The site's layout: a left rail (projects, a new project, the person's menu), the work in the middle, and a page
/// opened beside the conversation when one is asked for.
struct MacRoot: View {
  enum Pick: Hashable { case home, new, project(String), web(WebRef) }
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @State private var pick: Pick? = .home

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

  /// the site's rail: the name, the projects, a new project, and the person's menu at the foot
  var rail: some View {
    VStack(alignment: .leading, spacing: 0) {
      ScrollView {
        VStack(alignment: .leading, spacing: 2) {
          Text("The Workshop").font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink).padding(.horizontal, 12).padding(.top, 6).padding(.bottom, 18)
          item(.home, "Projects", "square.grid.2x2")
          ForEach(app.projects) { p in item(.project(p.path), p.name, typeSymbol(p.type)) }
          item(.new, "New project", "plus")
        }
        .padding(.horizontal, 10).padding(.vertical, 12)
      }
      Rectangle().fill(look.rule).frame(height: 1)
      AccountMenu(open: { pick = .web($0) }).padding(14)
    }
    .background(look.top)
  }

  func item(_ to: Pick, _ label: String, _ symbol: String) -> some View {
    let on = (pick ?? .home) == to
    return Button { pick = to } label: {
      HStack(spacing: 10) {
        Image(systemName: symbol).font(.system(size: 13)).frame(width: 18).foregroundStyle(on ? look.ink : look.soft)
        Text(label).font(WFont.sans(Size.body)).lineLimit(1).foregroundStyle(on ? look.ink : look.soft)
        Spacer(minLength: 0)
      }
      .padding(.horizontal, 12).padding(.vertical, 7)
      .background(on ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 6))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  @ViewBuilder var detail: some View {
    switch pick ?? .home {
    case .home:
      ProjectsHome(openProject: { pick = .project($0) }, newProject: { pick = .new })
    case .new:
      NewProjectView(started: { pick = .project($0) })
    case .project(let p):
      NavigationStack { ProjectScreen(path: p).background(look.background) }.id(p)
    case .web(let ref):
      WebScreen(ref: ref).id(ref.path)
    }
  }
}
