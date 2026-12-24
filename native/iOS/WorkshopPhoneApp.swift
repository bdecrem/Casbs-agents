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
        // Night's text is set a touch tight, as the mockup's body (-0.005em of 17)
        .tracking(app.look.key == "night" ? -0.085 : 0)
        .task {
          // one turn of the main loop after the first frame, then the remembered list, then the site's answer
          try? await Task.sleep(for: .milliseconds(50))
          app.remember()
          await app.load()
        }
    }
  }
}

/// For pictures in the simulator, and only against a Workshop on this computer (localhost): -WorkshopEmail and
/// -WorkshopPassword sign in, -WorkshopOpen <project path> opens a project, -WorkshopOverview 1 opens its overview,
/// -WorkshopSub </library> one of its pages, -WorkshopLook 1 the looks, -WorkshopList 1 starts on the list with the
/// last project beside it, -WorkshopSlide <0...1> holds the slide between the list (0) and the project (1)
enum DebugStart {
  static var local: Bool { ["localhost", "127.0.0.1"].contains(WorkshopAPI.shared.base.host ?? "") }
  static func arg(_ k: String) -> String? { local ? UserDefaults.standard.string(forKey: k) : nil }
}

struct PhoneRoot: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @Environment(\.scenePhase) var scene
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  @State private var choosingLook = DebugStart.arg("WorkshopLook") != nil

  /// Launch lands on the list alone, exactly as after signing in (Bart, Dec 17, the night look; Dec 18: with the last
  /// project loaded beside the list from the first frame the app froze on a restart, and never after a sign-in, which
  /// starts without one). Set this to true to open the last project at once again, as builds 4 and 5 did.
  static let reopenLastProject = false

  // the opening (Night.swift, Opening; OpeningOverlay below): only on a cold start, none with Reduce Motion
  @State private var openingDone = DebugStart.arg("WorkshopNoOpening") != nil

  var body: some View {
    content
      .overlay {
        if !openingDone && !reduceMotion {
          GeometryReader { safe in OpeningOverlay(top: safe.safeAreaInsets.top, done: { openingDone = true }) }
            .allowsHitTesting(false)
        }
      }
  }

  var content: some View {
    Group {
      switch app.phase {
      case .loading: look.background
      case .signedOut: SignInView()
      case .unreachable(let why): Unreachable(why: why)
      case .signedIn:
        PhoneShell(start: start, onList: startOnList, chooseLook: { choosingLook = true })
          .id(app.user?.handle)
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
    }
  }

  var start: PhoneShell.Side? {
    if let p = DebugStart.arg("WorkshopOpen") { return .project(p) }
    if DebugStart.arg("WorkshopNew") != nil { return .new }
    return Self.reopenLastProject ? app.lastProject.map { .project($0) } : nil
  }

  var startOnList: Bool {
    if DebugStart.arg("WorkshopList") != nil { return true }
    if DebugStart.arg("WorkshopOpen") != nil || DebugStart.arg("WorkshopNew") != nil { return false }
    return !(Self.reopenLastProject && app.lastProject != nil)
  }
}

/// The opening: a picture over the app for 2.5 seconds, drawn from the time alone. It takes no touches, reads nothing
/// from the app but whether someone is signed in (once, at its hold: signed in, the scene lands on the list's mark;
/// otherwise it fades away), and past its last moment it draws nothing even if nobody takes it away.
struct OpeningOverlay: View {
  var top: CGFloat
  var done: () -> Void
  @Environment(Workshop.self) var app
  /// pictures: -WorkshopOpeningAt <seconds> holds the opening at that time
  private let frozen: Double? = DebugStart.arg("WorkshopOpeningAt").flatMap { Double($0) }
  @State private var started = Date()
  @State private var landing: Bool?

  var body: some View {
    TimelineView(.animation(paused: frozen != nil)) { ctx in
      let elapsed: Double = frozen ?? ctx.date.timeIntervalSince(started)
      let away: Bool = landing == false
      let t: Double = away ? min(elapsed, Opening.hold) : elapsed
      let fade: Double = away ? max(0.0, 1.0 - (elapsed - Opening.hold) / 0.3) : 1.0
      GeometryReader { g in
        if elapsed < Opening.over {
          OpeningLayer(t: t, mark: Opening.mark(top: top), screen: g.size).opacity(fade)
        }
      }
      .ignoresSafeArea()
    }
    .allowsHitTesting(false)
    .task {
      guard frozen == nil else { return }
      try? await Task.sleep(for: .seconds(Opening.hold))
      let lands: Bool = app.phase == .signedIn
      landing = lands
      try? await Task.sleep(for: .seconds(lands ? Opening.over - Opening.hold : 0.35))
      done()
    }
  }
}

/// The Claude app's navigation (Bart, Dec 17): two views side by side, the list of projects on the left and the open
/// project on the right. On the list nothing of the project shows but a thin line at the right edge; a tap on a project
/// slides it in from the right while the list moves out to the left, following the finger when dragged. One project at a
/// time, no tabs. With Reduce Motion the two cross-fade instead of sliding.
struct PhoneShell: View {
  enum Side: Hashable { case project(String), new, web(WebRef) }
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  var chooseLook: () -> Void
  /// what is on the right, if anything
  @State private var side: Side?
  /// the right view is showing (else the list)
  @State private var onRight: Bool
  /// how far the finger has moved the views, in points: toward the list (+) or toward the right view (-)
  @State private var drag: CGFloat = 0
  @State private var dragging: Bool?
  /// pages opened from the project (sources, outputs, "What is this?"), pushed over it
  @State private var pushed: [WebRef] = []
  private let hold: CGFloat? = DebugStart.arg("WorkshopSlide").flatMap { Double($0) }.map { CGFloat($0) }

  init(start: Side?, onList: Bool, chooseLook: @escaping () -> Void) {
    self.chooseLook = chooseLook
    _side = State(initialValue: start)
    _onRight = State(initialValue: start != nil && !onList)
  }

  /// The Claude app's list, measured on a 393-point iPhone (Bart's screenshot, 921 px wide, 2.3435 px a point): the
  /// open project rests to the right with its left edge, a one-pixel line, at 820 px = 350 pt, so 43 pt of it stay on
  /// the screen. That strip is the project's own surface with its content hidden; the line is its edge, and at the top
  /// and the bottom it curves away with the display's corner (the curve runs 190 px = 81 pt, a continuous corner of 55).
  static let strip: CGFloat = 43
  /// how near the left edge a drag back to the list starts, as the system's own swipe back
  static let edge: CGFloat = 24
  /// the display's corner, which the system does not give out: 55 on a Face ID iPhone (measured above), 18 on a Face
  /// ID iPad, square on a phone with a home button
  static var corner: CGFloat {
    let w = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    guard (w?.safeAreaInsets.bottom ?? 0) > 0 else { return 0 }
    return UIDevice.current.userInterfaceIdiom == .pad ? 18 : 55
  }
  @Environment(\.displayScale) var scale

  /// the edge line: about as far from the surface as the Claude app's (24 → 64 of 255 in its dark look), in every look
  var edgeLine: Color { look.ink.opacity(look.dark ? 0.24 : 0.2) }
  var card: RoundedRectangle { RoundedRectangle(cornerRadius: Self.corner, style: .continuous) }

  var body: some View {
    GeometryReader { g in
      let w = g.size.width
      // the right view travels w - 43: at rest beside the list its first 43 points are on the screen
      let travel = w - Self.strip
      let p = hold ?? max(0, min(1, (onRight ? 1 : 0) - drag / travel))
      ZStack(alignment: .topLeading) {
        // the mockup's slide: the list shifts left by 30% of its width and dims to 35% while the project comes over it
        list
          .frame(width: w, height: g.size.height)
          .offset(x: reduceMotion ? 0 : -p * 0.3 * w)
          // (gone once the project is all the way over it, so nothing shows in the display's rounded corners)
          .opacity(reduceMotion ? 1.0 - Double(p) : p >= 1 ? 0.0 : 1.0 - 0.65 * Double(p))
          .allowsHitTesting(p < 0.5)
          .accessibilityHidden(p >= 0.5)
          .simultaneousGesture(side == nil ? nil : DragGesture(minimumDistance: 12).onChanged { t in
            follow(t, toward: -1) }.onEnded { t in settle(t, width: travel) })
        if reduceMotion, side != nil {
          // with Reduce Motion the right view does not slide, so the strip is drawn on its own and fades with the list
          look.background.frame(width: w, height: g.size.height)
            .mask { card.ignoresSafeArea() }
            .overlay { card.strokeBorder(edgeLine, lineWidth: 1 / scale).ignoresSafeArea() }
            .offset(x: travel).opacity(1 - p).allowsHitTesting(false).accessibilityHidden(true)
        }
        if let side {
          right(side)
            .frame(width: w, height: g.size.height)
            // in the strip only the surface shows: the project's content comes up over the first part of the slide
            .overlay { look.background.opacity(reduceMotion ? 0 : max(0.0, 1.0 - Double(p) / 0.3)).allowsHitTesting(false) }
            .mask { card.ignoresSafeArea() }
            .overlay { card.strokeBorder(edgeLine, lineWidth: 1 / scale).ignoresSafeArea().opacity(reduceMotion || p == 1 ? 0 : 1) }
            .offset(x: reduceMotion ? 0 : travel * (1 - p))
            .opacity(reduceMotion ? p : 1)
            .allowsHitTesting(p >= 0.5)
            .accessibilityHidden(p < 0.5)
            // back to the list: a drag from the left edge or along the top bar (the content scrolls sideways in places,
            // tables and the designs, so a drag there stays theirs)
            .simultaneousGesture(pushed.isEmpty ? DragGesture(minimumDistance: 12).onChanged { t in
              guard dragging == true || t.startLocation.x < Self.edge || t.startLocation.y < 52 else { return }
              follow(t, toward: 1) }.onEnded { t in settle(t, width: travel) } : nil)
        }
      }
    }
    .background(look.background)
    // the open project is not theirs any more (left on its Settings page, removed, deleted): the list, without it
    .onChange(of: gone) { _, yes in
      guard yes else { return }
      slide(false)
      Task { try? await Task.sleep(for: .milliseconds(500)); if gone { side = nil; pushed = [] } }
    }
  }

  var gone: Bool { if case .project(let p) = side { return app.place(p) == nil }; return false }

  var list: some View {
    ProjectList(current: { if case .project(let p) = side { return app.place(p) }; return nil }(),
                openProject: { p in if case .project(let a) = side, app.place(a) == p { slide(true) } else { show(.project(p)) } }, newProject: { show(.new) }, open: { show(.web($0)) }, chooseLook: chooseLook)
      .padding(.trailing, side == nil ? 0 : Self.strip)
      .background(look.background)
  }

  @ViewBuilder func right(_ s: Side) -> some View {
    NavigationStack(path: $pushed) {
      Group {
        switch s {
        case .project(let p):
          ProjectScreen(path: p, back: { slide(false) }, push: { pushed.append($0) },
                        overview: DebugStart.arg("WorkshopOverview") != nil ? true : nil,
                        sub: DebugStart.arg("WorkshopSub") ?? "")
            .id(p)
        case .new:
          // the page has its own "New project" title, so the bar has only the way back
          VStack(spacing: 0) {
            PhoneBar(title: "", back: { slide(false) }) { EmptyView() }
            NewProjectView(started: { show(.project($0)) }, open: { pushed.append($0) })
          }
        case .web(let ref):
          VStack(spacing: 0) {
            PhoneBar(title: ref.title, back: { slide(false) }) { EmptyView() }
            WebPage(path: ref.path).id(ref.path)
          }
        }
      }
      .background(look.background)
      .toolbar(.hidden, for: .navigationBar)
      .navigationDestination(for: WebRef.self) { WebScreen(ref: $0).background(look.background) }
    }
    .toolbarBackground(look.top, for: .navigationBar)
  }

  /// put a project (or the new-project page, or a page from the person's menu) on the right and slide to it
  func show(_ s: Side) {
    if side != s { pushed = []; side = s }
    slide(true)
  }

  func slide(_ toRight: Bool) {
    withAnimation(reduceMotion ? .easeInOut(duration: 0.25) : Motion.slide) {
      onRight = toRight; drag = 0
    }
  }

  /// the views follow the finger once it moves more across than up or down, only in the way that leads somewhere
  func follow(_ t: DragGesture.Value, toward: CGFloat) {
    if dragging == nil { dragging = abs(t.translation.width) > abs(t.translation.height) }
    guard dragging == true else { return }
    drag = toward > 0 ? max(0, t.translation.width) : min(0, t.translation.width)
  }

  /// let go: past a third of the way, or flicked that way, it goes on; otherwise it goes back
  func settle(_ t: DragGesture.Value, width: CGFloat) {
    defer { dragging = nil }
    guard dragging == true, drag != 0 else { drag = 0; return }
    let goes = abs(drag) > width / 3 || abs(t.predictedEndTranslation.width) > width / 2
    slide(goes ? drag < 0 : onRight)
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
