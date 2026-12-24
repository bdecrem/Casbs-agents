import SwiftUI

/// A project: its conversation under the conversation's own top bar (title and the help icon), and beside it the
/// overview or an opened page, as the site's page (lib/views/researcher.mjs project). On a Mac and an iPad the overview
/// is a 360-point panel on the right that stays open or shut as it was left; a source or output takes its place, half
/// the width. On an iPhone and an iPad the project has the Claude app's top bar instead (Bart, Dec 17): a back arrow to
/// the list of projects, the project's name, and a "..." menu with the conversation, the overview, its pages and "What
/// is this?"; on a phone the overview covers the conversation from the right. On a Mac the project's pages, the
/// overview first, are in the sidebar under the project, as the site's rail has them (Bart, Dec 18: Overview "is a PEER
/// to Library/Outputs/Lab Notebook"; the Mac "needs the UI for showing the Library/Outputs/Settings in the left sidebar,
/// like the web app has"): `SideNav` carries a click there to this screen and what is open back to the sidebar.
struct ProjectScreen: View {
  let path: String
  /// on an iPhone, back to the list of projects
  var back: (() -> Void)? = nil
  /// on a phone, opened pages are pushed
  var push: ((WebRef) -> Void)? = nil
  /// on a Mac, the sidebar's tree of the project's pages (MacRoot)
  var nav: SideNav? = nil
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @Environment(\.openURL) var openURL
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
  /// the width of the conversation and what is beside it, together
  @State private var room: CGFloat = 0
  // how wide a Mac's page beside the conversation and its overview were dragged; 0: never, or put back
  @AppStorage("paneWidth") private var paneWidth = 0.0
  @AppStorage("overviewWidth") private var overviewWidth = 0.0

  /// `overview` and `pane` set where the screen starts (the snapshots); otherwise the overview is as it was left
  init(path: String, back: (() -> Void)? = nil, push: ((WebRef) -> Void)? = nil, nav: SideNav? = nil,
       overview: Bool? = nil, pane: WebRef? = nil, sub: String = "", loaded: ProjectModel? = nil, conversation: ConversationModel? = nil) {
    self.path = path
    self.back = back
    self.push = push
    self.nav = nav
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
      PhoneBar(title: info?.project.name ?? app.projects.first { $0.path == path }?.name ?? "", at: conv?.thread?.where, open: open, back: { back?() }) { more }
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
    // the sidebar's tree: this project's pages, and which of them is open
    .onAppear { nav?.model = model; nav?.shown = shownSide }
    .onChange(of: shownSide) { _, v in nav?.shown = v }
    .onChange(of: nav?.askCount) { _, _ in if let nav { take(nav.asked) } }
    // renamed, or given to a new owner, while it is open: the same screen goes on at the address it has now
    .onChange(of: app.place(path)) { _, now in
      guard let now, now != model.path else { return }
      model.path = now
      conv?.project = now
      Task { await model.load() }
    }
    .task {
      app.opened(path)
      await model.load()
      if conv == nil, let info = model.info, info.project.conversation {
        // the latest conversation, as the site opens a project
        conv = ConversationModel(project: info.project.path, cid: info.conversations.first?.id)
      }
    }
  }

  #if os(iOS)
  /// the "..." menu on an iPhone and an iPad: the conversation, the overview (above Library, Bart, Dec 18), the project's
  /// pages (the open one ticked), and "What is this?". A Mac has these in its sidebar.
  var more: some View {
    Menu {
      if let info {
        Picker("Pages", selection: Binding(get: { overviewOpen && sub.isEmpty && pane == nil ? Self.overviewTag : sub },
                                           set: { v in
                                             if v == Self.overviewTag { sub = ""; pane = nil; setOverview(true) }
                                             else if v == Self.websiteTag { openWebsite() }
                                             else { if phone { setOverview(false) }; sub = v }
                                           })) {
          ForEach(info.pageList(overview: hasOverview), id: \.0) { s, label in Text(label).tag(s) }
        }
        .pickerStyle(.inline)
        if info.project.conversation {
          Divider()
          Button("What is this?") { open(helpRef) }
        }
      }
    } label: {
      // the mockup's dots, their right end 20 from the screen's edge (the bar's 10 and 10 here)
      Dots().foregroundStyle(look.soft)
        .frame(width: 44, height: 56).contentShape(Rectangle())
    }
    .menuStyle(.button).buttonStyle(.plain)
    .accessibilityLabel("More")
    .accessibilityHint("The project's pages")
  }
  #endif
  /// the overview's place in a list of the project's pages (a path under the project never starts with "#")
  static let overviewTag = "#overview"
  /// a Builder project's own website, which opens in the browser
  static let websiteTag = "#website"
  func openWebsite() { if let w = info?.website { openURL(WorkshopAPI.shared.url(w)) } }

  /// what is open beside the conversation (or instead of it), as the sidebar marks it: the overview, one of the pages,
  /// or nothing it lists ("")
  var shownSide: String {
    if !sub.isEmpty { return sub }
    // (a page opened before the project's address changed is still that page)
    if let pane, let info, let root = [info.project.path, path].first(where: { pane.path.hasPrefix($0) }) {
      let s = String(pane.path.dropFirst(root.count))
      return info.pageList.contains { $0.0 == s && !s.isEmpty } ? s : ""
    }
    return overviewOpen ? Self.overviewTag : ""
  }

  /// a click in the sidebar's tree: the overview opens or shuts as the site's rail does it; a page opens in the pane
  /// beside the conversation, or in its place in a project without one; the project's own row goes back to the
  /// conversation alone (or the type's own page)
  func take(_ s: String) {
    guard let info else { return }
    if s == Self.overviewTag {
      if pane != nil || !sub.isEmpty { pane = nil; sub = ""; setOverview(true) } else { setOverview(!overviewOpen) }
    } else if s == Self.websiteTag {
      openWebsite()
    } else if s.isEmpty {
      sub = ""; pane = nil
    } else if info.project.conversation {
      sub = ""
      pane = WebRef(path: info.project.path + s, title: info.pageList.first { $0.0 == s }?.1 ?? "")
    } else { sub = s }
  }

  @ViewBuilder var content: some View {
    if let info {
      if !sub.isEmpty {
        VStack(spacing: 0) {
          #if os(macOS)
          MacBar(title: info.pageList.first { $0.0 == sub }?.1 ?? "")
          #endif
          WebPage(path: info.project.path + sub, onSent: { await model.load() }).id(sub)
        }
      } else if info.project.conversation, let conv {
        HStack(spacing: 0) {
          VStack(spacing: 0) {
            #if os(macOS)
            ConvoTop(title: conv.thread?.title ?? (info.project.type == "reporter" ? info.project.name : "New conversation"), at: conv.thread?.where, phone: phone, open: open, openHelp: { open(helpRef) })
            #endif
            ConversationView(model: conv, project: model, open: open)
          }
          .frame(minWidth: 320, maxWidth: .infinity)
          if !phone { side }
        }
        .background(GeometryReader { g in Color.clear.onAppear { room = g.size.width }.onChange(of: g.size.width) { room = g.size.width } })
      } else if !info.project.conversation {
        VStack(spacing: 0) {
          #if os(macOS)
          MacBar(title: info.project.typeLabel)
          #endif
          WebPage(path: info.project.path, onSent: { await model.load() })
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

  /// beside the conversation: an opened page takes half the width; otherwise the overview, 360 wide, when open. On a Mac
  /// the line between them is dragged, as on the site
  @ViewBuilder var side: some View {
    if let pane {
      let kept: CGFloat? = paneWidth > 0 ? fit(paneWidth) : nil
      edge($paneWidth, now: kept ?? (room - 1) / 2)
      PaneView(ref: pane, close: { self.pane = nil }, sent: { await model.load() }).frame(minWidth: kept ?? 360, maxWidth: kept ?? .infinity)
    } else if overviewOpen {
      let w: CGFloat = overviewWidth > 0 ? fit(overviewWidth) : 360
      edge($overviewWidth, now: w)
      overviewPanel.frame(width: w)
    }
  }
  /// the site's limits (public/site.js): 300 for the pane, 440 left for the conversation
  func fit(_ w: Double) -> CGFloat { CGFloat(max(300.0, min(w, Double(room) - 440.0))) }
  func edge(_ kept: Binding<Double>, now: CGFloat) -> some View {
    Rectangle().fill(look.rule).frame(width: 1)
      #if os(macOS)
      .overlay { PaneGrip(kept: kept, now: now, fit: fit) }
      .zIndex(1)
      #endif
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

/// the conversation's own top bar (site.css .convo-top): its title on the left, the help icon on the right (the Overview
/// is in the sidebar since Dec 18)
struct ConvoTop: View {
  var title: String
  /// Reporter: the step the newsletter is at, or its next edition
  var at: ChatThread.Line? = nil
  var phone: Bool
  var open: (WebRef) -> Void = { _ in }
  var openHelp: () -> Void
  @Environment(\.look) var look

  var body: some View {
    HStack(spacing: 16) {
      Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1).truncationMode(.tail)
      if let at {
        Text(at.text).font(WFont.sans(14)).foregroundStyle(look.soft).lineLimit(1).truncationMode(.tail)
          .onTapGesture { open(at.page) }
          .accessibilityAddTraits(.isLink)
      }
      Spacer(minLength: 0)
      IconButton(kind: .help, label: "What is this?", phone: phone, action: openHelp)
    }
    .frame(height: phone ? 48 : 56)
    .padding(.leading, phone ? 16 : 24).padding(.trailing, phone ? 4 : 16)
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
        // the X's target is taller than the line: the row gives back what it adds above, and the drawing, not its target,
        // lines up with the panel's right edge (site.css .side-top)
        HStack {
          Text("Overview").font(WFont.sans(15, .semibold)).foregroundStyle(look.ink)
          Spacer()
          IconButton(kind: .close, label: "Close", phone: phone, action: close)
            .padding(.trailing, -IconButton.inset(phone: phone))
        }
        .padding(.top, phone ? -12 : -8)
        .padding(.bottom, phone ? 12 : 16)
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
  /// a form was sent on the page
  var sent: () async -> Void = {}
  @Environment(\.look) var look
  @State private var title = ""
  var body: some View {
    VStack(spacing: 0) {
      HStack {
        Text(title.isEmpty ? ref.title : title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1)
        Spacer()
        IconButton(kind: .close, label: "Close", action: close)
      }
      .padding(.leading, 24).padding(.trailing, 16).frame(height: 56)
      .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
      WebPage(path: ref.path, onTitle: { title = $0 }, onSent: sent).id(ref.path)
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

  /// the same, with the overview and a Builder project's website after the conversation when the project has them, in the
  /// order of the site's rail
  func pageList(overview: Bool) -> [(String, String)] {
    let all = pageList
    return [all[0]] + (overview ? [(ProjectScreen.overviewTag, "Overview")] : []) + (website != nil ? [(ProjectScreen.websiteTag, "Website")] : []) + all.dropFirst()
  }
}

/// The Mac's sidebar and the open project, in step (MacRoot): the project's model, so the sidebar can list its pages
/// under it; which of them is open (`shown`: ProjectScreen.overviewTag, a path under the project, or ""); and a click
/// in the sidebar for the project to take (`asked`, a path or the tag; `askCount` changes with every click, so the same
/// page asked twice is asked twice).
@MainActor @Observable
final class SideNav {
  var model: ProjectModel?
  var shown = ""
  private(set) var asked = ""
  private(set) var askCount = 0
  func ask(_ s: String) { asked = s; askCount += 1 }
}

#if os(iOS)
/// the top of a view beside the list on an iPhone, as the night-look mockup's .ch: 56 high under the status bar, the back
/// arrow (14 x 22, a 2.4 line in the ink) 16 from the left, the title 16 after it (20 semibold, -0.01em, the head colour),
/// the three dots (24 x 6) 20 from the right, a rule under it. The arrow and the dots keep 44-point targets.
struct PhoneBar<More: View>: View {
  var title: String
  /// Reporter: the step the newsletter is at, or its next edition, under its name
  var at: ChatThread.Line? = nil
  var open: (WebRef) -> Void = { _ in }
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
      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(WFont.sans(at == nil ? 20 : 17, .semibold)).tracking(-0.2).foregroundStyle(look.head).lineLimit(1).truncationMode(.tail)
          .accessibilityAddTraits(.isHeader)
        if let at {
          Button { open(at.page) } label: {
            Text(at.text).font(WFont.sans(13)).foregroundStyle(look.soft).lineLimit(1).truncationMode(.tail)
              // 44 high under a finger, from the middle of the bar to its rule
              .padding(.top, 18).padding(.bottom, 10).contentShape(Rectangle()).padding(.top, -18).padding(.bottom, -10)
          }
          .buttonStyle(.plain).accessibilityAddTraits(.isLink)
        }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      more()
    }
    .padding(.trailing, 10)
    .frame(height: 56)
    .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
  }
}
#else
/// The line between the conversation and what is beside it, dragged to set the width (site.js, the grip): 9 wide under the
/// pointer, 3 points in the accent while it is there; a double click puts the width back; VoiceOver moves it 24 at a time.
struct PaneGrip: View {
  @Binding var kept: Double
  var now: CGFloat
  var fit: (Double) -> CGFloat
  @Environment(\.look) var look
  @State private var lit = false
  @State private var from: CGFloat?
  var body: some View {
    ZStack {
      GripMouse(lit: { lit = $0 }, reset: { kept = 0 }) { dx in
        guard let dx else { from = nil; return }
        let start: CGFloat = from ?? now
        from = start
        kept = Double(fit(Double(start - dx)))
      }
      Rectangle().fill(look.accent).frame(width: 3).opacity(lit ? 1.0 : 0.0).allowsHitTesting(false)
    }
    .frame(width: 9).frame(maxHeight: .infinity)
    .accessibilityElement()
    .accessibilityLabel("Width of the pane")
    .accessibilityAdjustableAction { d in kept = Double(fit(Double(now) + (d == .increment ? 24.0 : -24.0))) }
  }
}

/// The grip's mouse, taken by AppKit: beside a web page, which sets its own pointer, SwiftUI's hover and drag are not sure.
struct GripMouse: NSViewRepresentable {
  var lit: (Bool) -> Void
  var reset: () -> Void
  /// how far to the right of where it was taken; nil when it is let go
  var moved: (CGFloat?) -> Void

  final class Handle: NSView {
    var mouse: GripMouse?
    private var start: CGFloat?
    private var over = false
    override var mouseDownCanMoveWindow: Bool { false }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
    override func resetCursorRects() { addCursorRect(bounds, cursor: .resizeLeftRight) }
    override func updateTrackingAreas() {
      super.updateTrackingAreas()
      trackingAreas.forEach(removeTrackingArea)
      addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseEnteredAndExited, .cursorUpdate, .activeInKeyWindow, .inVisibleRect], owner: self))
    }
    override func cursorUpdate(with event: NSEvent) { NSCursor.resizeLeftRight.set() }
    override func mouseEntered(with event: NSEvent) { over = true; mouse?.lit(true) }
    override func mouseExited(with event: NSEvent) { over = false; if start == nil { mouse?.lit(false) } }
    override func mouseDown(with event: NSEvent) {
      if event.clickCount == 2 { mouse?.reset(); return }
      start = event.locationInWindow.x
      mouse?.lit(true)
    }
    override func mouseDragged(with event: NSEvent) {
      guard let start else { return }
      NSCursor.resizeLeftRight.set()
      mouse?.moved(event.locationInWindow.x - start)
    }
    override func mouseUp(with event: NSEvent) {
      start = nil
      mouse?.moved(nil)
      mouse?.lit(over)
    }
  }
  func makeNSView(context: Context) -> Handle { let v = Handle(); v.mouse = self; return v }
  func updateNSView(_ v: Handle, context: Context) { v.mouse = self }
}

/// the bar over a project's page on a Mac: the page's name (the project's pages are in the sidebar)
struct MacBar: View {
  var title: String
  @Environment(\.look) var look
  var body: some View {
    Text(title).font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).lineLimit(1)
      .frame(maxWidth: .infinity, alignment: .leading)
      .frame(height: 56)
      .padding(.leading, 24).padding(.trailing, 16)
      .overlay(alignment: .bottom) { Rectangle().fill(look.rule).frame(height: 1) }
  }
}
#endif
