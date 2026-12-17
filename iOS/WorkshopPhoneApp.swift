import SwiftUI

@main
struct WorkshopPhoneApp: App {
  @State private var app = Workshop()
  init() { WFont.register() }
  var body: some Scene {
    WindowGroup {
      PhoneRoot()
        .environment(app)
        .environment(\.look, app.look)
        .preferredColorScheme(app.look.dark ? .dark : .light)
        .tint(app.look.accent)
        .task { await app.load() }
    }
  }
}

enum Route: Hashable {
  case project(String)
  case web(WebRef)
  case new
}

struct PhoneRoot: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @Environment(\.scenePhase) var scene
  @State private var path: [Route] = []

  var body: some View {
    Group {
      switch app.phase {
      case .loading: ZStack { look.background; ProgressView() }
      case .signedOut: SignInView()
      case .unreachable(let why): Unreachable(why: why)
      case .signedIn:
        NavigationStack(path: $path) {
          ProjectsHome(openProject: { path.append(.project($0)) }, newProject: { path.append(.new) })
            .background(look.background)
            .navigationTitle("")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
              ToolbarItem(placement: .topBarLeading) { Text("The Workshop").font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink) }
              ToolbarItem(placement: .topBarTrailing) { AccountMenu(open: { path.append(.web($0)) }) }
            }
            .navigationDestination(for: Route.self) { r in
              Group {
                switch r {
                case .project(let p): ProjectScreen(path: p, push: { path.append(.web($0)) })
                case .web(let ref): WebScreen(ref: ref)
                case .new: NewProjectView(started: { p in path.removeLast(); path.append(.project(p)) })
                }
              }
              .background(look.background)
            }
        }
        .toolbarBackground(look.top, for: .navigationBar)
      }
    }
    .onChange(of: scene) { if scene == .active { Task { await app.load() } } }
  }
}

struct Unreachable: View {
  var why: String
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var body: some View {
    VStack(spacing: 14) {
      Text(why).font(WFont.sans(Size.body)).foregroundStyle(look.soft).multilineTextAlignment(.center)
      Button("Try again") { Task { await app.load() } }.buttonStyle(WButton(quiet: true, small: true))
    }
    .padding(30)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .background(look.background)
  }
}
