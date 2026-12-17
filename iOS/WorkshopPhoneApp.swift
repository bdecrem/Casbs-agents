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

/// For pictures in the simulator, and only against a Workshop on this computer (localhost): -WorkshopEmail and
/// -WorkshopPassword sign in, -WorkshopOpen <project path> opens a project, -WorkshopOverview 1 opens its overview,
/// -WorkshopSub </library> one of its pages, -WorkshopHelp 1 the "What is this?" page, -WorkshopLook 1 the looks
enum DebugStart {
  static var local: Bool { ["localhost", "127.0.0.1"].contains(WorkshopAPI.shared.base.host ?? "") }
  static func arg(_ k: String) -> String? { local ? UserDefaults.standard.string(forKey: k) : nil }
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
  @State private var choosingLook = DebugStart.arg("WorkshopLook") != nil

  var body: some View {
    Group {
      switch app.phase {
      case .loading: ZStack { look.background; ProgressView() }
      case .signedOut: SignInView()
      case .unreachable(let why): Unreachable(why: why)
      case .signedIn:
        NavigationStack(path: $path) {
          // the site's top bar on a phone: the word, and the person's menu
          VStack(spacing: 0) {
            HStack {
              Text("The Workshop").font(WFont.sans(17, .semibold)).foregroundStyle(look.ink)
              Spacer()
              AccountMenu(open: { path.append(.web($0)) }, chooseLook: { choosingLook = true })
            }
            .padding(.horizontal, 16).frame(height: 52)
            .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
            ProjectsHome(openProject: { path.append(.project($0)) }, newProject: { path.append(.new) }, open: { path.append(.web($0)) })
          }
            .background(look.background)
            .toolbar(.hidden, for: .navigationBar)
            .navigationDestination(for: Route.self) { r in
              Group {
                switch r {
                case .project(let p):
                  ProjectScreen(path: p, push: { path.append(.web($0)) },
                                switchProject: { q in path.removeLast(); path.append(.project(q)) },
                                newProject: { path.removeLast(); path.append(.new) },
                                overview: DebugStart.arg("WorkshopOverview") != nil ? true : nil,
                                sub: DebugStart.arg("WorkshopSub") ?? "")
                  .id(p)
                case .web(let ref): WebScreen(ref: ref)
                case .new: NewProjectView(started: { p in path.removeLast(); path.append(.project(p)) }, open: { path.append(.web($0)) })
                }
              }
              .background(look.background)
            }
        }
        .toolbarBackground(look.top, for: .navigationBar)
      }
    }
    .sheet(isPresented: $choosingLook) {
      LookSettings(done: { choosingLook = false })
        .environment(app)
        .environment(\.look, app.look)
        .presentationDetents([.large])
        .presentationBackground { app.look.background }
    }
    .onChange(of: scene) { if scene == .active { Task { await app.load() } } }
    .task {
      guard let email = DebugStart.arg("WorkshopEmail"), let pw = DebugStart.arg("WorkshopPassword") else { return }
      await app.load()
      if app.phase != .signedIn { _ = await app.signIn(email: email, password: pw) }
      if let p = DebugStart.arg("WorkshopOpen") { path = [.project(p)] }
      if DebugStart.arg("WorkshopNew") != nil { path = [.new] }
    }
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
