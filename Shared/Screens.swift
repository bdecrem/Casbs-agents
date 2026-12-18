import SwiftUI

// ---- signing in: the site's own account, as on casbs.ola.cx/signin
struct SignInView: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @State private var email = ""
  @State private var password = ""
  @State private var error: String?
  @State private var busy = false
  @State private var signingUp = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        Text("Workshop").font(WFont.sans(Size.body + 1, .semibold)).foregroundStyle(look.ink).padding(.bottom, 64)
        Text("Sign in").font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink).padding(.bottom, 32)
        VStack(alignment: .leading, spacing: 24) {
          labeled("Email") {
            TextField("", text: $email).textFieldStyle(WField()).textContentType(.username)
              #if os(iOS)
              .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
              #endif
          }
          labeled("Password") {
            SecureField("", text: $password).textFieldStyle(WField()).textContentType(.password).onSubmit(go)
          }
          if let error { Text(error).font(WFont.sans(15, .semibold)).foregroundStyle(look.error).fixedSize(horizontal: false, vertical: true) }
          Button("Sign in", action: go).buttonStyle(WButton()).disabled(busy || email.isEmpty || password.isEmpty)
        }
        (Text("No account yet? ") + Text("Create one").foregroundColor(look.accent).underline() + Text(". Forgot your password? Write to Bart Decrem, who can send you a link to set a new one."))
          .font(WFont.sans(15)).foregroundStyle(look.soft).lineSpacing(4).fixedSize(horizontal: false, vertical: true)
          .padding(.top, 32)
          .onTapGesture { signingUp = true }
          .accessibilityAddTraits(.isButton)
      }
      .frame(maxWidth: 480, alignment: .leading)
      .padding(.horizontal, 24).padding(.vertical, 32)
      .frame(maxWidth: .infinity)
    }
    .background(look.background)
    .sheet(isPresented: $signingUp) { SignUpSheet() }
  }

  func labeled<C: View>(_ label: String, @ViewBuilder _ c: () -> C) -> some View {
    VStack(alignment: .leading, spacing: 6) { Text(label).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink); c() }
  }

  func go() {
    guard !busy else { return }
    busy = true; error = nil
    Task { error = await app.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password); busy = false }
  }
}

/// the site's sign-up page; once it has signed the person in, the app takes the session over
struct SignUpSheet: View {
  @Environment(Workshop.self) var app
  @Environment(\.dismiss) var dismiss
  @Environment(\.look) var look
  var body: some View {
    VStack(spacing: 0) {
      HStack { Text("Create an account").font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink); Spacer(); Button("Close") { dismiss() }.buttonStyle(.plain).foregroundStyle(look.soft) }
        .padding(16)
      WebPage(path: "/signup", onPath: { path in
        guard path != "/signup", path != "/signin" else { return }
        Task { await WebStore.pull(); await app.load(); if app.phase == .signedIn { dismiss() } }
      })
    }
    .frame(minWidth: 460, minHeight: 640)
    .background(look.background)
  }
}

// ---- the list of projects (the left view on the iPhone, the sidebar on the Mac), as the Claude app lists its chats:
// the title at the top, the projects most recently opened first, and at the bottom a search and a new project
struct ProjectList: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  /// the project open on the other side, marked in the list
  var current: String?
  var openProject: (String) -> Void
  var newProject: () -> Void
  var open: (WebRef) -> Void
  #if os(iOS)
  var chooseLook: () -> Void = {}
  #endif
  @State private var query = ""

  #if os(iOS)
  // A phone, from the night-look mockup (Bart, Dec 17, claude.ai/artifact/DCc4k3TLRPpwNUrvaQXLfx), whose screen is 390 x 844
  // with a 54-point status bar. Positions are taken from the safe area's top and bottom, so they hold on every iPhone:
  //   header      the icon's mark, 32 square with an 8 corner, and "Workshop" 28 semibold at -0.015em in the look's head
  //               colour, 11 apart; 22 from the left; the mark's top 12 below the safe area (66 - 54)
  //   rows        from 24 below the header (122 - 98), 12 in from both sides of the list, 56 high with a 13 corner, no
  //               gap; inside, 18 to the drawing (22 square, line 1.6), 20 to the name (18, regular)
  //   bottom      18 from both sides, 12 apart: the person's initials (a 54 circle), the search (54 high, round, 18
  //               inside, a 20 drawing 10 before "Search" at 18) and + (a 54 circle in the accent); their bottom on the
  //               safe area's (34 above the screen's edge, as the mockup), 12 above the edge on a phone without a home
  //               indicator. Circles and the search are the pane's colour with a 1-point inset rule.
  // The list is laid out in its own width: with a project resting at the right, 43 less (PhoneShell).
  static let rowHeight: CGFloat = 56, margin: CGFloat = 22, rowInset: CGFloat = 12, control: CGFloat = 54
  @FocusState private var searching: Bool
  @Environment(OpeningClock.self) private var clock: OpeningClock?

  var body: some View {
    // the list follows the opening frame by frame on its own timeline, which stands still once the opening is over
    TimelineView(.animation(paused: !(clock?.running ?? false))) { ctx in
      listBody(clock.flatMap { $0.running ? $0.time(ctx.date) : nil })
    }
  }

  func listBody(_ opening: Double?) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      header(opening)
        .padding(.leading, Self.margin).padding(.top, 12)
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0) {
          if app.projects.isEmpty { quiet("You have no projects yet.") }
          else if shown.isEmpty { quiet("No project has that in its name.") }
          ForEach(Array(shown.enumerated()), id: \.element.id) { n, p in
            let rise = opening.map { Opening.row(n, $0) } ?? 1
            Button { openProject(p.path) } label: { phoneRow(p) }
              .buttonStyle(.plain)
              .accessibilityAddTraits(p.path == current ? .isSelected : [])
              .opacity(rise)
              .offset(y: 14 * (1 - rise))
          }
        }
        .padding(.horizontal, Self.rowInset)
        .padding(.top, 24).padding(.bottom, 12)
      }
      .scrollDismissesKeyboard(.immediately)
      .safeAreaInset(edge: .bottom, spacing: 0) {
        let up = opening.map { Opening.p($0, Opening.bar) } ?? 1
        bottomBar.opacity(up).offset(y: 16 * (1 - up))
      }
    }
    .refreshable { await app.load() }
  }

  /// the mark and the name; the mark is where the opening's scene lands, so it shows only once it has
  func header(_ opening: Double?) -> some View {
    let landed = opening.map { $0 >= Opening.shrink.1 } ?? true
    let word = opening.map { Opening.p($0, Opening.title) } ?? 1
    return HStack(spacing: 11) {
      WorkshopMark(size: 32)
        .opacity(landed ? 1 : 0)
        .background(GeometryReader { g in Color.clear.preference(key: MarkFrameKey.self, value: g.frame(in: .global)) })
      Text("Workshop").font(WFont.sans(28, .semibold)).tracking(-0.42).foregroundStyle(look.head)
        .opacity(word).offset(x: -8 * (1 - word))
    }
    .frame(height: 32)
    .accessibilityElement(children: .combine)
    .accessibilityAddTraits(.isHeader)
  }

  /// the person, the search and a new project, low on the screen, the rows fading out behind them
  var bottomBar: some View {
    // with no home indicator (iPhone SE) there is no inset to sit on: 12 above the screen's edge instead
    let home = Self.homeIndicator && !searching
    return HStack(spacing: 12) {
      AccountMenu(open: open, chooseLook: chooseLook, round: Self.control)
      HStack(spacing: 10) {
        LineIcon.search.foregroundStyle(look.key == "night" ? Color(hex: 0x8c8076) : look.soft)
        TextField("", text: $query, prompt: Text("Search").foregroundColor(look.faint))
          .textFieldStyle(.plain).font(WFont.sans(18)).foregroundStyle(look.ink)
          .autocorrectionDisabled().textInputAutocapitalization(.never).submitLabel(.search)
          .focused($searching)
        if !query.isEmpty {
          Button { query = "" } label: { WIcon(kind: .plus, size: 16).rotationEffect(.degrees(45)).foregroundStyle(look.soft).frame(width: 32, height: Self.control).contentShape(Rectangle()) }
            .buttonStyle(.plain).accessibilityLabel("Clear the search")
        }
      }
      .padding(.leading, 18).padding(.trailing, query.isEmpty ? 18 : 6)
      .frame(height: Self.control)
      .background(look.pane, in: Capsule())
      .overlay(Capsule().strokeBorder(look.rule, lineWidth: 1))
      Button(action: newProject) {
        LineIcon.plus.foregroundStyle(look.onAccent)
          .frame(width: Self.control, height: Self.control).background(look.accent, in: Circle()).contentShape(Circle())
      }
      .buttonStyle(DipStyle())
      .accessibilityLabel("New project")
    }
    .padding(.horizontal, 18)
    .padding(.top, 8)
    .padding(.bottom, home ? 0 : 12)
    .background(alignment: .top) {
      // the rows fade out over the 40 points above the controls; behind the controls the page is solid, so no name
      // shows through the search field
      VStack(spacing: 0) {
        LinearGradient(colors: [look.bottom.opacity(0), look.bottom], startPoint: .top, endPoint: .bottom).frame(height: 40)
        look.bottom
      }
        .padding(.top, -32)
        .ignoresSafeArea(edges: .bottom)
        .allowsHitTesting(false)
    }
  }

  /// a Face ID iPhone (the home indicator takes the bottom 34 points); the window's own insets, without the keyboard
  static var homeIndicator: Bool {
    let w = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    return (w?.safeAreaInsets.bottom ?? 0) > 0
  }

  func phoneRow(_ p: ProjectRow) -> some View {
    let on = p.path == current
    return HStack(spacing: 20) {
      // the site's drawings at the mockup's size: 22 points, a 1.6 line (1.6 of 22 is 1.16 in their 16 box)
      WIcon(kind: .type(p.type), size: 22, weight: 1.6 * 16 / 22).foregroundStyle(on ? look.ink : look.soft)
      Text(p.name).font(WFont.sans(18)).foregroundStyle(look.ink).lineLimit(1).truncationMode(.tail)
      Spacer(minLength: 4)
      if !p.mine { Text(p.owner).font(WFont.sans(Size.tiny)).foregroundStyle(look.soft).lineLimit(1) }
    }
    .padding(.horizontal, 18)
    .frame(maxWidth: .infinity, minHeight: Self.rowHeight, alignment: .leading)
    .background(on ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 13))
    .contentShape(Rectangle())
  }
  #else
  let titleSize: CGFloat = Size.body, rowFont: CGFloat = Size.body, rowPad: CGFloat = 7, control: CGFloat = 32
  #endif

  var shown: [ProjectRow] {
    let q = query.trimmingCharacters(in: .whitespaces)
    let all = app.orderedProjects
    return q.isEmpty ? all : all.filter { $0.name.localizedCaseInsensitiveContains(q) || (!$0.mine && $0.owner.localizedCaseInsensitiveContains(q)) }
  }

  #if os(macOS)
  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 12) {
        Text("Workshop").font(WFont.sans(titleSize, .semibold)).foregroundStyle(look.head)
          .accessibilityAddTraits(.isHeader)
        Spacer(minLength: 0)
        #if os(iOS)
        AccountMenu(open: open, chooseLook: chooseLook)
        #endif
      }
      // the title, the rows' drawings and the search's drawing on one line, 22 from the edge (the rows' 10 and their own 12)
      #if os(iOS)
      .padding(.leading, 22).padding(.trailing, 10).frame(minHeight: 52)
      #else
      .padding(.horizontal, 22).padding(.top, 18).padding(.bottom, 14)
      #endif
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 2) {
          if app.projects.isEmpty { quiet("You have no projects yet.") }
          else if shown.isEmpty { quiet("No project has that in its name.") }
          ForEach(shown) { p in
            Button { openProject(p.path) } label: { row(p) }
              .buttonStyle(.plain)
              .accessibilityAddTraits(p.path == current ? .isSelected : [])
          }
        }
        .padding(.horizontal, 10).padding(.vertical, 6)
      }
      .scrollDismissesKeyboard(.immediately)
      // the bottom: the search and a new project, as the Claude app has them
      HStack(spacing: 10) {
        HStack(spacing: 8) {
          WIcon(kind: .search, size: 16).foregroundStyle(look.soft)
          TextField("", text: $query, prompt: Text("Search").foregroundColor(look.soft))
            .textFieldStyle(.plain).font(WFont.sans(rowFont)).foregroundStyle(look.ink)
            .autocorrectionDisabled()
            #if os(iOS)
            .textInputAutocapitalization(.never).submitLabel(.search)
            #endif
          if !query.isEmpty {
            Button { query = "" } label: { WIcon(kind: .plus, size: 14).rotationEffect(.degrees(45)).foregroundStyle(look.soft).frame(width: 28, height: control).contentShape(Rectangle()) }
              .buttonStyle(.plain).accessibilityLabel("Clear the search")
          }
        }
        .padding(.leading, 12).padding(.trailing, query.isEmpty ? 12 : 2)
        .frame(minHeight: control)
        .background(look.field, in: RoundedRectangle(cornerRadius: control * 0.35, style: .continuous))
        .overlay(RoundedRectangle(cornerRadius: control * 0.35, style: .continuous).strokeBorder(look.rule, lineWidth: 1))
        Button(action: newProject) {
          WIcon(kind: .plus, size: control * 0.45, weight: 1.6).foregroundStyle(look.onAccent)
            .frame(width: control, height: control).background(look.accent, in: Circle()).contentShape(Circle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("New project")
        #if os(macOS)
        .help("New project")
        #endif
      }
      .padding(.horizontal, 10).padding(.top, 8).padding(.bottom, 12)
      #if os(macOS)
      Rectangle().fill(look.rule).frame(height: 1)
      AccountMenu(open: open).padding(14)
      #endif
    }
    .refreshable { await app.load() }
  }
  #endif

  func quiet(_ s: String) -> some View {
    #if os(iOS)
    Text(s).font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(.horizontal, 18).frame(minHeight: Self.rowHeight)
    #else
    Text(s).font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(.horizontal, 12).padding(.vertical, rowPad)
    #endif
  }

  #if os(macOS)
  func row(_ p: ProjectRow) -> some View {
    let on = p.path == current
    return HStack(spacing: 12) {
      WIcon(kind: .type(p.type), size: 18).foregroundStyle(on ? look.ink : look.soft).frame(width: 20)
      Text(p.name).font(WFont.sans(rowFont, on ? .medium : .regular)).foregroundStyle(look.ink).lineLimit(1).truncationMode(.tail)
      Spacer(minLength: 4)
      if !p.mine { Text(p.owner).font(WFont.sans(Size.small)).foregroundStyle(look.soft).lineLimit(1) }
    }
    .padding(.horizontal, 12).padding(.vertical, rowPad)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(on ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 8))
    .contentShape(Rectangle())
  }
  #endif
}

/// a page's title with "What is this?" (or "?" on a phone) and anything else at its right, as the site's .title-row
struct TitleRow<Extra: View>: View {
  var title: String
  var help: String
  var open: (WebRef) -> Void
  @ViewBuilder var extra: () -> Extra
  @Environment(\.look) var look
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var phone: Bool { sizeClass == .compact }
  #else
  let phone = false
  #endif
  var body: some View {
    HStack(alignment: .center, spacing: 16) {
      Text(title).font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink).frame(maxWidth: .infinity, alignment: .leading)
      Button { open(WebRef(path: "/help/\(help)", title: "What is this?")) } label: {
        Text(phone ? "?" : "What is this?").font(WFont.sans(phone ? 16 : 14)).foregroundStyle(look.soft)
          .frame(minWidth: phone ? 44 : nil, minHeight: 44).contentShape(Rectangle())
      }
      .buttonStyle(.plain).accessibilityLabel("What is this?")
      extra()
    }
    .padding(.bottom, 32)
  }
}

// ---- a new project: pick a type, name it (the site's /new)
struct NewProjectView: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var started: (String) -> Void
  var open: (WebRef) -> Void = { _ in }
  @State private var type = "researcher"
  @State private var name = ""
  @State private var error: String?
  @State private var busy = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        TitleRow(title: "New project", help: "new", open: open) { EmptyView() }
          .padding(.bottom, -4)
        VStack(spacing: 0) {
          ForEach(Array(app.types.enumerated()), id: \.element.id) { n, t in
            if n > 0 { Rectangle().fill(look.rule).frame(height: 1) }
            Button { type = t.key } label: {
              HStack(alignment: .center, spacing: 18) {
                WIcon(kind: .type(t.key), size: 22, weight: 0.95).foregroundStyle(type == t.key ? look.accent : look.soft)
                VStack(alignment: .leading, spacing: 2) {
                  HStack(alignment: .firstTextBaseline, spacing: 10) {
                    Text(t.label).font(WFont.sans(16, .semibold)).foregroundStyle(look.ink)
                    if !t.ready { Text("Not ready yet").font(WFont.sans(13)).foregroundStyle(look.soft) }
                  }
                  Text(t.what).font(WFont.sans(14)).foregroundStyle(look.soft).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                WIcon(kind: .check, size: 16).foregroundStyle(look.accent).opacity(type == t.key ? 1 : 0)
              }
              .padding(.vertical, 18).padding(.horizontal, 20)
              .background(type == t.key ? look.raise : .clear)
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
          }
        }
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .overlay(RoundedRectangle(cornerRadius: 12).stroke(look.rule, lineWidth: 1))
        .padding(.bottom, 32)
        VStack(alignment: .leading, spacing: 6) {
          Text("Project name").font(WFont.sans(15, .semibold)).foregroundStyle(look.ink)
          Text("A working title. You can change it later.").font(WFont.sans(14)).foregroundStyle(look.soft).padding(.bottom, 2)
          TextField("", text: $name).textFieldStyle(WField()).onSubmit(go)
        }
        .padding(.bottom, 24)
        if let error { Text(error).font(WFont.sans(15)).foregroundStyle(look.error).padding(.bottom, 16) }
        Button("Start project", action: go).buttonStyle(WButton()).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
      }
      .frame(maxWidth: 640, alignment: .leading)
      .padding(.horizontal, 24).padding(.vertical, 40)
      .frame(maxWidth: .infinity)
    }
  }

  func go() {
    guard !busy, !name.trimmingCharacters(in: .whitespaces).isEmpty else { return }
    busy = true; error = nil
    Task {
      switch await app.newProject(type: type, name: name) {
      case .success(let path): name = ""; started(path)
      case .failure(let e): error = e.localizedDescription
      }
      busy = false
    }
  }
}

// ---- the person's menu: account pages, the look, signing out (the site's menu under their name)
struct AccountMenu: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var open: (WebRef) -> Void
  #if os(macOS)
  @Environment(\.openSettings) var openSettings
  #else
  var chooseLook: () -> Void = {}
  /// on the phone's list: a circle this wide with the person's initials, at the bottom left as the Claude app has it
  var round: CGFloat? = nil
  #endif
  var initials: String {
    let words = (app.user?.name ?? "").split(separator: " ").prefix(2)
    let s = words.compactMap { $0.first.map(String.init) }.joined().uppercased()
    return s.isEmpty ? "?" : s
  }
  var body: some View {
    Menu {
      Button("Account") { open(WebRef(path: "/account", title: "Account")) }
      Button("Teams") { open(WebRef(path: "/teams", title: "Teams")) }
      if app.user?.owner == true { Button("Site admin") { open(WebRef(path: "/owners", title: "Site admin")) } }
      Divider()
      // the four looks as tiles (LookChooser.swift): the Settings window on the Mac, a sheet on the iPhone
      #if os(macOS)
      Button("Look…") { openSettings() }
      #else
      Button("Look") { chooseLook() }
      #endif
      Divider()
      Button("Sign out") { Task { await app.signOut() } }
    } label: {
      #if os(iOS)
      if let round {
        Text(initials).font(WFont.sans(17, .semibold)).foregroundStyle(look.ink)
          .frame(width: round, height: round).background(look.pane, in: Circle())
          .overlay(Circle().strokeBorder(look.rule, lineWidth: 1))
          .contentShape(Circle())
      } else { nameLabel }
      #else
      nameLabel
      #endif
    }
    #if os(iOS)
    .accessibilityLabel(app.user?.name ?? "You")
    #endif
    .menuStyle(.button)
    .buttonStyle(.plain)
    .fixedSize()
  }

  var nameLabel: some View {
    HStack(spacing: 6) {
      Text(app.user?.name ?? "You").font(WFont.sans(Size.small, .medium)).foregroundStyle(look.ink).lineLimit(1)
      WIcon(kind: .updown, size: 16).foregroundStyle(look.soft)
    }
  }
}

