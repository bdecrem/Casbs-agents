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
      VStack(alignment: .leading, spacing: 22) {
        Text("The Workshop").font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
        VStack(alignment: .leading, spacing: 8) {
          Text("Ask your sources").font(WFont.sans(Size.title + 6, .semibold)).foregroundStyle(look.ink)
          Text("Assistants that do research work for CASBS fellows: they find and read sources, answer with quotes and page numbers, and make newsletters.")
            .font(WFont.sans(Size.body)).foregroundStyle(look.soft).lineSpacing(3).fixedSize(horizontal: false, vertical: true)
        }
        VStack(alignment: .leading, spacing: 14) {
          labeled("Email") {
            TextField("", text: $email).textFieldStyle(WField()).textContentType(.username)
              #if os(iOS)
              .keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled()
              #endif
          }
          labeled("Password") {
            SecureField("", text: $password).textFieldStyle(WField()).textContentType(.password).onSubmit(go)
          }
          if let error { Text(error).font(WFont.sans(Size.small)).foregroundStyle(look.error).fixedSize(horizontal: false, vertical: true) }
          Button(busy ? "Signing in" : "Sign in", action: go).buttonStyle(WButton()).disabled(busy || email.isEmpty || password.isEmpty)
        }
        HStack(spacing: 6) {
          Text("New here?").foregroundStyle(look.soft)
          Button("Create an account") { signingUp = true }.buttonStyle(.plain).foregroundStyle(look.ink).underline()
        }
        .font(WFont.sans(Size.small))
      }
      .frame(maxWidth: 420, alignment: .leading)
      .padding(28)
      .frame(maxWidth: .infinity)
      .padding(.top, 40)
    }
    .background(look.background)
    .sheet(isPresented: $signingUp) { SignUpSheet() }
  }

  func labeled<C: View>(_ label: String, @ViewBuilder _ c: () -> C) -> some View {
    VStack(alignment: .leading, spacing: 6) { Text(label).font(WFont.sans(Size.small, .medium)).foregroundStyle(look.ink); c() }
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

// ---- a person's projects, as the site's /<handle> page lists them
struct ProjectsHome: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var openProject: (String) -> Void
  var newProject: () -> Void

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline) {
          Text("Projects").font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink)
          Spacer()
          Button("New project", action: newProject).buttonStyle(WButton(small: true))
        }
        .padding(.bottom, 18)
        if app.projects.isEmpty {
          Text("You have no projects yet.").font(WFont.sans(Size.body)).foregroundStyle(look.soft)
        }
        ForEach(app.projects) { p in
          Button { openProject(p.path) } label: { ProjectRowView(p: p) }.buttonStyle(.plain)
          Rectangle().fill(look.rule).frame(height: 1)
        }
      }
      .frame(maxWidth: 720, alignment: .leading)
      .padding(20)
      .frame(maxWidth: .infinity)
    }
    .refreshable { await app.load() }
  }
}

struct ProjectRowView: View {
  var p: ProjectRow
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      Image(systemName: typeSymbol(p.type)).font(.system(size: 16)).foregroundStyle(look.soft).frame(width: 22)
      VStack(alignment: .leading, spacing: 3) {
        Text(p.name).font(WFont.sans(Size.body, .medium)).foregroundStyle(look.ink).multilineTextAlignment(.leading)
        Text(detail).font(WFont.sans(Size.tiny)).foregroundStyle(look.soft)
      }
      Spacer(minLength: 0)
    }
    .padding(.vertical, 12)
    .contentShape(Rectangle())
  }
  var detail: String {
    let label = app.types.first { $0.key == p.type }?.label ?? p.type.capitalized
    var parts = [p.mine ? label : "\(label), \(p.owner)'s"]
    if p.members > 1 { parts.append("\(p.members) members") }
    parts.append("started \(dayOf(p.createdAt))")
    return parts.joined(separator: " · ")
  }
}

// ---- a new project: pick a type, name it (the site's /new)
struct NewProjectView: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  var started: (String) -> Void
  @State private var type = "researcher"
  @State private var name = ""
  @State private var error: String?
  @State private var busy = false

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 18) {
        Text("New project").font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink)
        VStack(spacing: 8) {
          ForEach(app.types) { t in
            Button { type = t.key } label: {
              HStack(alignment: .top, spacing: 12) {
                Image(systemName: typeSymbol(t.key)).font(.system(size: 18)).foregroundStyle(look.ink).frame(width: 26)
                VStack(alignment: .leading, spacing: 3) {
                  HStack(spacing: 8) {
                    Text(t.label).font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
                    if !t.ready { Text("Not ready yet").font(WFont.sans(Size.tiny)).foregroundStyle(look.soft) }
                  }
                  Text(t.what).font(WFont.sans(Size.small)).foregroundStyle(look.soft).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 0)
                if type == t.key { Image(systemName: "checkmark").font(.system(size: 14, weight: .semibold)).foregroundStyle(look.accent) }
              }
              .padding(14)
              .background(type == t.key ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 6))
              .overlay(RoundedRectangle(cornerRadius: 6).stroke(type == t.key ? look.soft : look.rule, lineWidth: 1))
              .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
          }
        }
        VStack(alignment: .leading, spacing: 6) {
          Text("Project name").font(WFont.sans(Size.small, .medium)).foregroundStyle(look.ink)
          TextField("", text: $name).textFieldStyle(WField()).onSubmit(go)
          Text("A working title. You can change it later.").font(WFont.sans(Size.tiny)).foregroundStyle(look.soft)
        }
        if let error { Text(error).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
        Button(busy ? "Starting" : "Start project", action: go).buttonStyle(WButton()).disabled(busy || name.trimmingCharacters(in: .whitespaces).isEmpty)
      }
      .frame(maxWidth: 560, alignment: .leading)
      .padding(20)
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
  var body: some View {
    Menu {
      Button("Account") { open(WebRef(path: "/account", title: "Account")) }
      Button("Teams") { open(WebRef(path: "/teams", title: "Teams")) }
      if app.user?.owner == true { Button("Site admin") { open(WebRef(path: "/owners", title: "Site admin")) } }
      Divider()
      Picker("Look", selection: Binding(get: { app.look.key }, set: { k in Task { await app.setLook(k) } })) {
        ForEach(Look.names, id: \.0) { Text($0.1).tag($0.0) }
      }
      Divider()
      Button("Sign out") { Task { await app.signOut() } }
    } label: {
      HStack(spacing: 6) {
        Text(app.user?.name ?? "You").font(WFont.sans(Size.small, .medium)).foregroundStyle(look.ink).lineLimit(1)
        Image(systemName: "chevron.up.chevron.down").font(.system(size: 10)).foregroundStyle(look.soft)
      }
    }
    .menuStyle(.button)
    .buttonStyle(.plain)
    .fixedSize()
  }
}

// ---- a project: its conversation (or, for a type without one, its page), with its other pages a tap away
struct ProjectScreen: View {
  let path: String
  /// on a phone the other pages are pushed; on a Mac and an iPad they open in the pane beside the conversation
  var push: ((WebRef) -> Void)? = nil
  @Environment(\.look) var look
  @State private var model: ProjectModel
  @State private var conv: ConversationModel?
  @State private var pane: WebRef?
  @State private var overview = false

  init(path: String, push: ((WebRef) -> Void)? = nil) {
    self.path = path
    self.push = push
    _model = State(initialValue: ProjectModel(path: path))
  }

  var info: ProjectInfo? { model.info }

  var body: some View {
    Group {
      if let info {
        if info.project.conversation, let conv {
          HStack(spacing: 0) {
            ConversationView(model: conv, project: model, open: open).frame(minWidth: 320)
            if let pane, push == nil {
              Rectangle().fill(look.rule).frame(width: 1)
              PaneView(ref: pane, close: { self.pane = nil }).frame(minWidth: 380, idealWidth: 520)
            }
          }
        } else if !info.project.conversation {
          WebPage(path: info.project.path)
        }
      } else if let p = model.problem {
        VStack(spacing: 12) {
          Text(p).font(WFont.sans(Size.body)).foregroundStyle(look.soft).multilineTextAlignment(.center)
          Button("Try again") { Task { await model.load() } }.buttonStyle(WButton(quiet: true, small: true))
        }.padding(30)
      } else { ProgressView() }
    }
    .navigationTitle(conv?.thread?.title ?? info?.project.name ?? "")
    #if os(iOS)
    .navigationBarTitleDisplayMode(.inline)
    #endif
    .toolbar { if info?.project.conversation == true { tools } }
    .sheet(isPresented: $overview) { OverviewSheet(model: model, open: { ref in overview = false; open(ref) }) }
    .task {
      await model.load()
      if conv == nil, let info = model.info, info.project.conversation {
        conv = ConversationModel(project: info.project.path, cid: info.conversations.first?.id)
      }
    }
  }

  func open(_ ref: WebRef) {
    if let push { push(ref) } else { pane = ref }
  }

  @ToolbarContentBuilder var tools: some ToolbarContent {
    ToolbarItemGroup(placement: .primaryAction) {
      Menu {
        Button { Task { if let n = await model.newConversation() { switchTo(n) } } } label: { Label("New conversation", systemImage: "square.and.pencil") }
        if let list = info?.conversations, !list.isEmpty {
          Section("Conversations") {
            ForEach(list) { c in
              Button { switchTo(c.id) } label: {
                if c.id == conv?.cid { Label(c.title, systemImage: "checkmark") } else { Text(c.title) }
              }
            }
          }
        }
      } label: { Label("Conversations", systemImage: "bubble.left.and.bubble.right") }
      Button { overview = true } label: { Label("Overview", systemImage: "sidebar.right") }
      #if os(iOS)
      // on the Mac these pages are in the sidebar, as on the site
      Menu {
        ForEach(info?.pages ?? [], id: \.path) { p in Button(p.label) { open(WebRef(path: p.path, title: p.label)) } }
        if let t = conv?.thread {
          Divider()
          Button("This conversation on the site") { open(WebRef(path: t.path, title: t.title)) }
        }
      } label: { Label("Pages", systemImage: "ellipsis.circle") }
      #endif
    }
  }

  func switchTo(_ n: Int) {
    guard let info else { return }
    conv = ConversationModel(project: info.project.path, cid: n)
  }
}

/// a page of the site beside the conversation, with its name and a way to close it
struct PaneView: View {
  var ref: WebRef
  var close: () -> Void
  @Environment(\.look) var look
  @State private var title = ""
  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Text(title.isEmpty ? ref.title : title).font(WFont.sans(Size.small, .semibold)).foregroundStyle(look.ink).lineLimit(1)
        Spacer()
        Button("Close", action: close).buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
      }
      .padding(.horizontal, 16).padding(.vertical, 10)
      Rectangle().fill(look.rule).frame(height: 1)
      WebPage(path: ref.path, onTitle: { title = $0 }).id(ref.path)
    }
  }
}

/// a page of the site on its own (pushed on a phone)
struct WebScreen: View {
  var ref: WebRef
  @State private var title = ""
  var body: some View {
    WebPage(path: ref.path, onTitle: { title = $0 })
      .navigationTitle(title.isEmpty ? ref.title : title)
      #if os(iOS)
      .navigationBarTitleDisplayMode(.inline)
      #endif
  }
}

/// The project's overview, as the site's: the question, the plan, the jobs and the conversations.
struct OverviewSheet: View {
  var model: ProjectModel
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  @Environment(\.dismiss) var dismiss

  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Text("Overview").font(WFont.sans(Size.heading, .semibold)).foregroundStyle(look.ink)
        Spacer()
        Button("Close") { dismiss() }.buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
      }
      .padding(20)
      ScrollView {
        VStack(alignment: .leading, spacing: 24) {
          if let info = model.info {
            section("Question") {
              if info.question.isEmpty { muted("Not written yet. I will write it with you.") }
              else { Text(info.question).font(WFont.sans(Size.body)).foregroundStyle(look.ink).fixedSize(horizontal: false, vertical: true) }
            }
            section("Plan") {
              if info.plan.isEmpty { muted("I will propose one once I understand the project.") }
              else {
                MarkdownView(text: info.plan, size: Size.small + 1, paper: true)
                  .padding(16).background(Look.paper, in: RoundedRectangle(cornerRadius: 4))
                muted(info.planStatus == "signed" ? "Approved by \(info.signedBy ?? "a member")\(info.signedAt.map { ", \(dayOf($0))" } ?? "")." : "Waiting for your approval in the conversation.")
              }
            }
            if !info.jobs.isEmpty {
              section("Jobs") {
                ForEach(info.jobs) { j in
                  Button { open(WebRef(path: j.path, title: j.name)) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                      Text(j.name).font(WFont.sans(Size.body, .medium)).foregroundStyle(look.ink).multilineTextAlignment(.leading)
                      Text(j.state).font(WFont.sans(Size.tiny)).foregroundStyle(look.soft).multilineTextAlignment(.leading)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
                  }.buttonStyle(.plain)
                }
              }
            }
          }
        }
        .padding(.horizontal, 20).padding(.bottom, 30)
      }
    }
    .frame(minWidth: 420, minHeight: 520)
    .background(look.background)
    .task { await model.load() }
  }

  func section<C: View>(_ title: String, @ViewBuilder _ c: () -> C) -> some View {
    VStack(alignment: .leading, spacing: 10) { Text(title).font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink); c() }
  }
  func muted(_ s: String) -> some View { Text(s).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
}
