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
        Text("The Workshop").font(WFont.sans(Size.body + 1, .semibold)).foregroundStyle(look.ink).padding(.bottom, 64)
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
  // a phone: a 52-point bar and a 20-point title; rows at least 44 high; the search and the button 44 high
  let titleSize: CGFloat = 20, rowFont: CGFloat = 17, rowPad: CGFloat = 11, control: CGFloat = 44
  #else
  let titleSize: CGFloat = Size.body, rowFont: CGFloat = Size.body, rowPad: CGFloat = 7, control: CGFloat = 32
  #endif

  var shown: [ProjectRow] {
    let q = query.trimmingCharacters(in: .whitespaces)
    let all = app.orderedProjects
    return q.isEmpty ? all : all.filter { $0.name.localizedCaseInsensitiveContains(q) || (!$0.mine && $0.owner.localizedCaseInsensitiveContains(q)) }
  }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 12) {
        Text("The Workshop").font(WFont.sans(titleSize, .semibold)).foregroundStyle(look.ink)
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

  func quiet(_ s: String) -> some View {
    Text(s).font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(.horizontal, 12).padding(.vertical, rowPad)
  }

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
  #endif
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
      HStack(spacing: 6) {
        Text(app.user?.name ?? "You").font(WFont.sans(Size.small, .medium)).foregroundStyle(look.ink).lineLimit(1)
        WIcon(kind: .updown, size: 16).foregroundStyle(look.soft)
      }
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .fixedSize()
  }
}

