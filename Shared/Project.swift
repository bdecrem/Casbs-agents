import SwiftUI

/// A project: its conversation under the conversation's own top bar (title, "What is this?", and for a Researcher the
/// Overview button with the step the work is at), and beside it the overview or an opened page, as the site's page
/// (lib/views/researcher.mjs project). On a Mac and an iPad the overview is a 360-point panel on the right that stays
/// open or shut as it was left; a source or output takes its place, half the width. On an iPhone and an iPad the
/// project has the Claude app's top bar instead (Bart, Dec 17): a back arrow to the list of projects, the project's
/// name, and a "..." menu with its pages, the overview and "What is this?"; on a phone the overview covers the
/// conversation from the right. On a Mac the "..." menu with the pages sits at the end of the conversation's bar.
struct ProjectScreen: View {
  let path: String
  /// on an iPhone, back to the list of projects
  var back: (() -> Void)? = nil
  /// on a phone, opened pages are pushed
  var push: ((WebRef) -> Void)? = nil
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var phone: Bool { sizeClass == .compact }
  #else
  let phone = false
  #endif
  @State private var model: ProjectModel
  @State private var conv: ConversationModel?
  @State private var pane: WebRef?
  @AppStorage("overviewOpen") private var overviewKept = false
  @State private var overviewHere: Bool?
  @State private var sub = ""

  /// `overview` and `pane` set where the screen starts (the snapshots); otherwise the overview is as it was left
  init(path: String, back: (() -> Void)? = nil, push: ((WebRef) -> Void)? = nil,
       overview: Bool? = nil, pane: WebRef? = nil, sub: String = "", loaded: ProjectModel? = nil, conversation: ConversationModel? = nil) {
    self.path = path
    self.back = back
    self.push = push
    _model = State(initialValue: loaded ?? ProjectModel(path: path))
    _conv = State(initialValue: conversation)
    _overviewHere = State(initialValue: overview)
    _pane = State(initialValue: pane)
    _sub = State(initialValue: sub)
  }

  var info: ProjectInfo? { model.info }
  var hasOverview: Bool { info?.hasOverview ?? false }
  // the overview is shut on a phone until asked for; on a Mac and an iPad it is as it was left
  var overviewOpen: Bool { hasOverview && (overviewHere ?? (phone ? false : overviewKept)) }
  func setOverview(_ v: Bool) { overviewHere = v; if !phone { overviewKept = v } }
  var helpRef: WebRef { WebRef(path: "/help/\(info?.help ?? "conversation")", title: "What is this?") }

  var body: some View {
    VStack(spacing: 0) {
      #if os(iOS)
      PhoneBar(title: info?.project.name ?? app.projects.first { $0.path == path }?.name ?? "", back: { back?() }) { more }
      #endif
      content
        // on a phone the overview covers the conversation from the right; the bar stays above it
        .overlay {
          if phone, overviewOpen, sub.isEmpty {
            overviewPanel.background(look.solid).transition(.move(edge: .trailing))
          }
        }
        .clipped()
    }
    .animation(.easeOut(duration: 0.2), value: overviewOpen)
    #if os(macOS)
    .navigationTitle(conv?.thread?.title ?? info?.project.name ?? "")
    .toolbar(.hidden)
    #endif
    .task {
      app.opened(path)
      await model.load()
      if conv == nil, let info = model.info, info.project.conversation {
        // the latest conversation, as the site opens a project
        conv = ConversationModel(project: info.project.path, cid: info.conversations.first?.id)
      }
    }
  }

  /// the "..." menu: the project's pages (the open one ticked); on an iPhone and an iPad also the overview and "What is this?",
  /// which a Mac keeps on the conversation's bar
  var more: some View {
    Menu {
      if let info {
        Picker("Pages", selection: $sub) {
          ForEach(info.pageList, id: \.0) { s, label in Text(label).tag(s) }
        }
        .pickerStyle(.inline)
        #if os(iOS)
        if info.project.conversation {
          Divider()
          if hasOverview { Button("Overview") { sub = ""; pane = nil; setOverview(true) } }
          Button("What is this?") { open(helpRef) }
        }
        #endif
      }
    } label: {
      #if os(iOS)
      // the mockup's dots, their right end 20 from the screen's edge (the bar's 10 and 10 here)
      Dots().foregroundStyle(look.soft)
        .frame(width: 44, height: 56).contentShape(Rectangle())
      #else
      WIcon(kind: .more, size: 22).foregroundStyle(look.soft)
        .frame(width: 44, height: 44).contentShape(Rectangle())
      #endif
    }
    .menuStyle(.button).buttonStyle(.plain)
    #if os(macOS)
    .menuIndicator(.hidden).fixedSize()
    #endif
    .accessibilityLabel("More")
    .accessibilityHint("The project's pages")
  }

  @ViewBuilder var content: some View {
    if let info {
      if !sub.isEmpty {
        VStack(spacing: 0) {
          #if os(macOS)
          MacBar(title: info.pageList.first { $0.0 == sub }?.1 ?? "") { more }
          #endif
          WebPage(path: info.project.path + sub).id(sub)
        }
      } else if info.project.conversation, let conv {
        HStack(spacing: 0) {
          VStack(spacing: 0) {
            #if os(macOS)
            ConvoTop(title: conv.thread?.title ?? "New conversation", help: info.help ?? "conversation", hasOverview: hasOverview,
                     open: overviewOpen && pane == nil, step: info.step, phone: phone,
                     toggle: { if pane != nil && !phone { pane = nil; setOverview(true) } else { setOverview(!overviewOpen) } },
                     openHelp: { open(helpRef) }) { more }
            #endif
            ConversationView(model: conv, project: model, open: open)
          }
          .frame(minWidth: 320, maxWidth: .infinity)
          if !phone { side }
        }
      } else if !info.project.conversation {
        VStack(spacing: 0) {
          #if os(macOS)
          MacBar(title: info.project.typeLabel) { more }
          #endif
          WebPage(path: info.project.path)
        }
      }
    } else if let p = model.problem {
      VStack(spacing: 12) {
        Text(p).font(WFont.sans(Size.body)).foregroundStyle(look.soft).multilineTextAlignment(.center)
        Button("Try again") { Task { await model.load() } }.buttonStyle(WButton(quiet: true, small: true))
      }
      .padding(30).frame(maxWidth: .infinity, maxHeight: .infinity)
    } else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
  }

  /// beside the conversation: an opened page takes half the width; otherwise the overview, 360 wide, when open
  @ViewBuilder var side: some View {
    if let pane {
      Rectangle().fill(look.rule).frame(width: 1)
      PaneView(ref: pane, close: { self.pane = nil }).frame(minWidth: 360, maxWidth: .infinity)
    } else if overviewOpen {
      Rectangle().fill(look.rule).frame(width: 1)
      overviewPanel.frame(width: 360)
    }
  }

  var overviewPanel: some View {
    OverviewPanel(model: model, conv: conv, phone: phone,
                  close: { setOverview(false) },
                  open: { ref in if phone { setOverview(false) }; open(ref) },
                  switchTo: { n in if phone { setOverview(false) }; switchTo(n) },
                  newConversation: { Task { if let n = await model.newConversation() { if phone { setOverview(false) }; switchTo(n) } } })
  }

  func open(_ ref: WebRef) {
    if phone, let push { push(ref) } else { pane = ref }
  }

  func switchTo(_ n: Int) {
    guard let info else { return }
    conv = ConversationModel(project: info.project.path, cid: n)
  }
}

/// the conversation's own top bar (site.css .convo-top): its title on the left; "What is this?" and the Overview button
/// with the step the work is at on the right
struct ConvoTop<More: View>: View {
  var title: String
  var help: String
  var hasOverview: Bool
  var open: Bool
  var step: ProjectInfo.StepAt?
  var phone: Bool
  var toggle: () -> Void
  var openHelp: () -> Void
  /// the project's "..." menu, at the end
  @ViewBuilder var more: () -> More
  @Environment(\.look) var look

  var body: some View {
    HStack(spacing: 16) {
      Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1).truncationMode(.tail)
        .frame(maxWidth: .infinity, alignment: .leading)
      HStack(spacing: 8) {
        Button(action: openHelp) {
          Text(phone ? "?" : "What is this?").font(WFont.sans(phone ? 16 : 14)).foregroundStyle(look.soft)
            .frame(minWidth: phone ? 44 : nil, minHeight: phone ? 44 : 36).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("What is this?")
        if hasOverview {
          Button(action: toggle) {
            HStack(spacing: 8) {
              WIcon(kind: .panel, size: 18)
              (Text("Overview") + ((phone ? nil : step).map { Text(" step \($0.at) of \($0.of)").foregroundColor(look.faint) } ?? Text("")))
                .font(WFont.sans(14)).lineLimit(1)
            }
            .foregroundStyle(open ? look.ink : look.soft)
            .padding(.horizontal, 12).frame(minHeight: 36)
            .background(open ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
          }
          .buttonStyle(.plain)
          .accessibilityAddTraits(open ? .isSelected : [])
        }
        more()
      }
      .fixedSize()
    }
    .frame(height: phone ? 48 : 56)
    .padding(.leading, phone ? 16 : 24).padding(.trailing, phone ? 4 : 8)
    .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
  }
}

/// The project's overview, as the site's (.side.info): the question and the plan, each folding, with "Talk about this";
/// the plan's steps marked done, now and to come; the newest jobs; the conversations, the open one marked; and a new one.
struct OverviewPanel: View {
  var model: ProjectModel
  var conv: ConversationModel?
  var phone: Bool
  var close: () -> Void
  var open: (WebRef) -> Void
  var switchTo: (Int) -> Void
  var newConversation: () -> Void
  @Environment(\.look) var look
  @State private var questionOpen = true
  @State private var planOpen = true

  var connected: Bool { conv?.thread?.connected != false }
  func say(_ k: String) -> String { model.info?.say?[k] ?? (k == "plan" ? "I want to talk about the plan" : "I want to talk about the question") }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        HStack(alignment: .firstTextBaseline) {
          Text("Overview").font(WFont.sans(15, .semibold)).foregroundStyle(look.ink)
          Spacer()
          Button("Close", action: close).buttonStyle(.plain).font(WFont.sans(14)).foregroundStyle(look.soft)
        }
        .padding(.bottom, 24)
        if let info = model.info {
          fold("Question", $questionOpen) {
            if info.question.isEmpty { muted("Not written yet. I will write it with you.") }
            else {
              Text(info.question).foregroundStyle(look.ink).fixedSize(horizontal: false, vertical: true).textSelection(.enabled)
              talk("question")
            }
          }
          fold("Plan", $planOpen) {
            if info.plan.isEmpty { muted("I will propose one once I understand the project.") }
            else {
              MarkdownView(text: info.plan, size: 14, marks: PlanMarks.of(info.planSteps))
              talk("plan")
              muted(info.planStatus == "signed" ? "Approved by \(info.signedBy ?? "a member")\(info.signedAt.map { ", \(dayOf($0))" } ?? "")." : "Waiting for your approval in the conversation.")
                .padding(.top, 12)
            }
          }
          if !info.jobs.isEmpty {
            section("Jobs") {
              ForEach(info.jobs.prefix(5)) { j in
                item(j.name, j.state, current: false) { open(WebRef(path: j.path, title: j.name)) }
              }
            }
          }
          section("Conversations") {
            ForEach(info.conversations) { c in
              item(c.title, [c.startedBy ?? "", dayOf(c.lastAt)].filter { !$0.isEmpty }.joined(separator: ", "), current: c.id == conv?.cid) { switchTo(c.id) }
            }
            Button("Start a new conversation", action: newConversation)
              .buttonStyle(.plain).foregroundStyle(look.accent).underline().padding(.top, 6)
          }
        }
      }
      .font(WFont.sans(14))
      .padding(.horizontal, phone ? 20 : 28).padding(.top, 18).padding(.bottom, 40)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
    .task { await model.load() }
  }

  func fold<C: View>(_ title: String, _ shown: Binding<Bool>, @ViewBuilder _ c: () -> C) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Button { withAnimation(.easeOut(duration: 0.15)) { shown.wrappedValue.toggle() } } label: {
        HStack(spacing: 8) {
          FoldMark(open: shown.wrappedValue, color: look.faint)
          Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink)
        }
        .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      if shown.wrappedValue { VStack(alignment: .leading, spacing: 0) { c() } }
    }
    .padding(.bottom, shown.wrappedValue ? 32 : 20)
  }

  func section<C: View>(_ title: String, @ViewBuilder _ c: () -> C) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).padding(.bottom, 8)
      c()
    }
    .padding(.bottom, 32)
  }

  func item(_ title: String, _ sub: String, current: Bool, _ action: @escaping () -> Void) -> some View {
    Button(action: action) {
      VStack(alignment: .leading, spacing: 2) {
        Text(title).font(WFont.sans(14, current ? .semibold : .regular))
          .foregroundStyle(current ? look.ink : look.accent).underline(!current)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
        if !sub.isEmpty { Text(sub).font(WFont.sans(13)).foregroundStyle(look.soft) }
      }
      .padding(.vertical, 6)
      .frame(maxWidth: .infinity, alignment: .leading).contentShape(Rectangle())
    }
    .buttonStyle(.plain)
  }

  @ViewBuilder func talk(_ k: String) -> some View {
    if connected, let conv {
      Button("Talk about this") { conv.say(say(k)); if phone { close() } }
        .buttonStyle(.plain).font(WFont.sans(13)).foregroundStyle(look.accent).underline().padding(.top, 12)
    }
  }

  func muted(_ s: String) -> some View { Text(s).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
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
        Text(title.isEmpty ? ref.title : title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1)
        Spacer()
        Button("Close", action: close).buttonStyle(.plain).font(WFont.sans(14)).foregroundStyle(look.soft)
      }
      .padding(.horizontal, 24).frame(height: 56)
      .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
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

extension ProjectInfo {
  /// the project's pages, as the site's rail lists them: the conversation (or the type's own page) first, then the others
  /// (Library, Outputs, Lab Notebook, Settings; Reporter's Editions, Stories, Brief), each with its path under the project
  var pageList: [(String, String)] {
    let first: (String, String) = project.conversation ? ("", "Conversation") : ("", project.typeLabel)
    let rest = pages.compactMap { p -> (String, String)? in
      let s = String(p.path.dropFirst(project.path.count))
      return s.isEmpty || !p.path.hasPrefix(project.path) ? nil : (s, p.label)
    }
    return [first] + rest
  }
}

#if os(iOS)
/// the top of a view beside the list on an iPhone, as the night-look mockup's .ch: 56 high under the status bar, the back
/// arrow (14 x 22, a 2.4 line in the ink) 16 from the left, the title 16 after it (20 semibold, -0.01em, the head colour),
/// the three dots (24 x 6) 20 from the right, a rule under it. The arrow and the dots keep 44-point targets.
struct PhoneBar<More: View>: View {
  var title: String
  var back: () -> Void
  @ViewBuilder var more: () -> More
  @Environment(\.look) var look
  var body: some View {
    HStack(spacing: 0) {
      Button(action: back) {
        LineIcon.back.foregroundStyle(look.ink)
          .padding(.leading, 16).padding(.trailing, 16)
          .frame(height: 56).contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel("Projects")
      .accessibilityHint("Back to the list of projects")
      Text(title).font(WFont.sans(20, .semibold)).tracking(-0.2).foregroundStyle(look.head).lineLimit(1).truncationMode(.tail)
        .frame(maxWidth: .infinity, alignment: .leading)
        .accessibilityAddTraits(.isHeader)
      more()
    }
    .padding(.trailing, 10)
    .frame(height: 56)
    .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
  }
}
#else
/// the bar over a project's page on a Mac: the page's name, and the project's "..." menu at the right
struct MacBar<More: View>: View {
  var title: String
  @ViewBuilder var more: () -> More
  @Environment(\.look) var look
  var body: some View {
    HStack(spacing: 16) {
      Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1)
        .frame(maxWidth: .infinity, alignment: .leading)
      more()
    }
    .frame(height: 56)
    .padding(.leading, 24).padding(.trailing, 8)
    .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
  }
}
#endif
