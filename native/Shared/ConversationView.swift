import SwiftUI
import UniformTypeIdentifiers

/// A conversation with the project's assistant, as the site's conversation page has it: what each person said, the
/// steps the assistant took, its answer as it is written, what it proposes (sources to approve, a paper search, a key),
/// the plan waiting for approval at the end, and the box to write in pinned at the bottom.
struct ConversationView: View {
  @Bindable var model: ConversationModel
  var project: ProjectModel
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  @Environment(Workshop.self) var app
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  @State private var picking = false
  @FocusState private var writing: Bool
  #if os(iOS)
  static let side: CGFloat = 16
  #else
  static let side: CGFloat = 20
  #endif

  var info: ProjectInfo? { project.info }
  /// the lamp waits in a conversation nothing has been said in yet (not Reporter's, which greets first); it goes as soon
  /// as the first message is on its way
  var lampShown: Bool {
    guard let info, info.project.type != "reporter" else { return false }
    let loaded = model.cid == nil || model.thread != nil
    return loaded && empty && !model.sending
  }
  var reporter: Bool { info?.project.type == "reporter" }
  var empty: Bool { (model.thread?.items.isEmpty ?? true) && model.live == nil }
  var planWaiting: Bool { (info?.plan.isEmpty == false) && info?.planStatus != "signed" && model.cid != nil && model.live == nil && !reporter }
  var say: [String: String] { info?.say ?? ["question": "I want to talk about the question", "plan": "I want to talk about the plan", "change": "Please change the plan:"] }

  var body: some View {
    ZStack {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 24) {
            if empty { start } else {
              ForEach(Array((model.thread?.items ?? []).enumerated()), id: \.offset) { _, item in row(item) }
              if planWaiting, let plan = info?.plan { planCard(plan) }
              if let live = model.live { liveAnswer(live) } else if let w = model.thread?.working { working(w) }
            }
            if let p = model.problem { Text(p).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
            Color.clear.frame(height: 1).id("end")
          }
          .frame(maxWidth: 720, alignment: .leading)
          .padding(.horizontal, Self.side).padding(.vertical, 24)
          .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        // the box to write in floats over the end of the conversation, as in the mockup
        .safeAreaInset(edge: .bottom, spacing: 0) { dock(reader) }
        .onChange(of: model.thread?.items.count) { withAnimation { reader.scrollTo("end", anchor: .bottom) } }
        .onChange(of: model.live) { reader.scrollTo("end", anchor: .bottom) }
        // an answer that ends may have proposed a plan, named the project or started a job
        .onChange(of: model.answering) { if !model.answering { Task { await project.load() } } }
        .onChange(of: planWaiting) { if planWaiting { withAnimation { reader.scrollTo("end", anchor: .bottom) } } }
        .onAppear { reader.scrollTo("end", anchor: .bottom) }
        .onChange(of: model.thread?.items.count) {
          // pictures in the simulator, against a local Workshop only: -WorkshopAt designs scrolls to the designs
          if ["localhost", "127.0.0.1"].contains(WorkshopAPI.shared.base.host ?? ""), let at = UserDefaults.standard.string(forKey: "WorkshopAt") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { reader.scrollTo(at, anchor: .top) }
          }
        }
      }
      .overlay { lamp }
    }
    .task(id: model.cid) { await model.load() }
    .onChange(of: model.focusAsked) { writing = true }
    .fileImporter(isPresented: $picking, allowedContentTypes: [.pdf, .commaSeparatedText, .tabSeparatedText, UTType(filenameExtension: "xlsx") ?? .data], allowsMultipleSelection: true) { r in
      if case .success(let urls) = r { Task { await model.upload(urls) } }
    }
  }

  // ---- before the first message: Reporter greets as its first message; the others show the lamp (below)
  @ViewBuilder var start: some View {
    if reporter {
      MarkdownView(text: info?.greeting ?? "What is the newsletter about, and who will read it?")
    }
  }

  /// The desk lamp (Night.swift), its middle at 44% of the screen's height as in the mockup (on a Mac, of the
  /// conversation's), 268 wide. It comes in over 0.6 s from 96%, and on the first message fades and lifts away
  /// (up 12% of its height, to 90%), on the curve; with Reduce Motion it only fades.
  var lamp: some View {
    GeometryReader { g in
      let frame = g.frame(in: .global)
      #if os(iOS)
      let screen = (g.size.height + frame.minY + (Self.window?.safeAreaInsets.bottom ?? 0))
      let y = 0.44 * screen - frame.minY
      #else
      let y = 0.44 * g.size.height
      #endif
      ZStack {
        if lampShown {
          DeskLamp()
            .transition(reduceMotion ? .opacity : .asymmetric(insertion: .opacity.combined(with: .scale(scale: 0.96)).combined(with: .offset(y: 8)),
                                                              removal: .opacity.combined(with: .scale(scale: 0.9)).combined(with: .offset(y: -17))))
        }
      }
      .position(x: g.size.width / 2, y: y)
    }
    .animation(Motion.curve(0.6), value: lampShown)
    .allowsHitTesting(false)
  }
  #if os(iOS)
  static var window: UIWindow? { UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first }
  #endif

  // ---- one turn
  @ViewBuilder func row(_ item: Item) -> some View {
    switch item {
    case .person(_, let who, let text):
      // the mockup's .msg: the raised colour, round but for the corner nearest the box, 12 by 16 inside; someone else's
      // message in a shared project keeps their name over it
      VStack(alignment: .trailing, spacing: 4) {
        if who != app.user?.name { Text(who).font(WFont.sans(13, .medium)).foregroundStyle(look.soft) }
        Text(text).font(WFont.sans(Size.body)).foregroundStyle(look.ink).lineSpacing(3).textSelection(.enabled)
          .padding(.horizontal, 16).padding(.vertical, 12)
          .background(look.raise, in: UnevenRoundedRectangle(topLeadingRadius: 20, bottomLeadingRadius: 20, bottomTrailingRadius: 6, topTrailingRadius: 20))
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
      .padding(.leading, 60)
    case .answer(let text):
      MarkdownView(text: text).environment(\.openURL, OpenURLAction { url in follow(url) })
    case .steps(let steps, let line, let whole):
      StepsView(steps: steps, line: line, whole: whole, open: { open(WebRef(path: $0, title: $1)) })
    case .event(let text, let href, let linkText):
      if let href, let linkText, text.hasPrefix(linkText) {
        (Text(linkText).foregroundStyle(look.accent).underline() + Text(text.dropFirst(linkText.count)).foregroundStyle(look.soft))
          .font(WFont.sans(Size.body)).fixedSize(horizontal: false, vertical: true)
          .onTapGesture { open(WebRef(path: href, title: linkText)) }
      } else {
        Text(text).font(WFont.sans(Size.body)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
      }
    case .error(let text):
      Text(text).font(WFont.sans(Size.small)).foregroundStyle(look.error).fixedSize(horizontal: false, vertical: true)
    case .proposals(let list, let bar):
      ProposalsView(list: list, bar: bar, model: model, open: open)
    case .made(let made):
      MadeView(made: made, open: open)
    case .designs(_, let list, let current, let pick, let note):
      DesignsView(list: list, current: current, pick: pick, note: note, choose: { d in Task { await model.choose(d) } }, open: open).id("designs")
    case .draft(let d):
      DraftView(draft: d, open: open)
    case .unknown:
      if let at = model.thread?.path {
        Link(destination: WorkshopAPI.shared.url(at)) { Text("Open this on the website").underline() }
          .font(WFont.sans(Size.body)).foregroundStyle(look.accent)
      }
    }
  }

  /// a link in an answer: an address on this site opens beside the conversation, anything else in the browser
  func follow(_ url: URL) -> OpenURLAction.Result {
    let base = WorkshopAPI.shared.base
    if url.host == nil || url.host == base.host {
      var path = url.path
      if let q = url.query { path += "?\(q)" }
      open(WebRef(path: path, title: url.lastPathComponent))
      return .handled
    }
    return .systemAction
  }

  @ViewBuilder var planButtons: some View {
    Button(model.thread?.waiting == true || model.thread?.connected == false ? "Approve plan" : "Approve and start") { Task { await model.signPlan(); await project.load() } }
      .buttonStyle(WButton(small: true))
    Button("Ask for a change") { model.say(say["change"] ?? "Please change the plan:") }
      .buttonStyle(.plain).font(WFont.sans(Size.body)).foregroundStyle(look.accent).underline()
  }

  // ---- the plan waiting for approval, whole, with its button (the site's .plan-card: raised, a rule, 12 round)
  func planCard(_ plan: String) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Proposed plan").font(WFont.sans(17, .semibold)).foregroundStyle(look.ink)
      MarkdownView(text: plan, size: Size.body)
      // side by side, or one under the other where they do not fit on a line each (a small phone, large text)
      ViewThatFits(in: .horizontal) {
        HStack(spacing: 20) { planButtons }.fixedSize()
        VStack(alignment: .leading, spacing: 14) { planButtons }
      }
      .padding(.top, 8)
    }
    .padding(24)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(look.raise, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(look.rule, lineWidth: 1))
  }

  // ---- what runs in the background, as the site's .working: it opens the search
  func working(_ w: ChatThread.Line) -> some View {
    HStack(spacing: 8) {
      ProgressView().controlSize(.small)
      Text(w.text).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
    }
    .contentShape(Rectangle())
    .onTapGesture { open(WebRef(path: w.href, title: "Story search")) }
    .accessibilityAddTraits(.isLink)
  }

  // ---- the answer being written, in the order it happens: a sentence, the steps under it, the next sentence
  func liveAnswer(_ live: Live) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      ForEach(Array(live.blocks.enumerated()), id: \.offset) { _, b in
        switch b {
        case .text(let t): MarkdownView(text: t)
        case .steps(let s):
          VStack(alignment: .leading, spacing: 3) {
            ForEach(Array(s.enumerated()), id: \.offset) { _, x in
              Text(x).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
            }
          }
        }
      }
      if let e = live.error { Text(e).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
      HStack(spacing: 8) {
        ProgressView().controlSize(.small)
        Text(live.by == "you" ? "I am answering." : "I am answering \(live.by).").font(WFont.sans(Size.small)).foregroundStyle(look.soft)
      }
    }
  }

  // ---- the box to write in, at the bottom (the mockup's .comp): 116 high (it grows with what is written), a 22 corner,
  // the pane's colour with the stronger rule inside its edge, 14 from the sides and 30 above the screen's edge; the words
  // 20 in and 18 down at 18 points, "Write to me" in the faint colour; the send button a 42 circle 12 from the corner,
  // raised and quiet until there is something to send, then the accent. Adding files is the same circle at the left.
  // Over it: files on their way, and an ask further up that still waits for an answer (the site's .waiting), which goes to it.
  func dock(_ reader: ScrollViewProxy) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Group {
        if let asks = model.thread?.asks, model.live == nil {
          Button { withAnimation { reader.scrollTo(place(of: asks.id), anchor: .top) } } label: {
            Text(asks.text).font(WFont.sans(14, .medium)).foregroundStyle(look.accent).multilineTextAlignment(.leading)
              .padding(.horizontal, 14).padding(.vertical, 9).modifier(OverText())
          }
          .buttonStyle(.plain)
        }
        if !model.uploads.isEmpty {
          VStack(alignment: .leading, spacing: 4) {
            ForEach(Array(model.uploads.enumerated()), id: \.offset) { _, u in
              Text(u.line).foregroundStyle(u.failed ? look.error : look.soft).monospacedDigit().fixedSize(horizontal: false, vertical: true)
            }
          }
          .font(WFont.sans(14)).padding(.horizontal, 14).padding(.vertical, 10).modifier(OverText())
        }
      }
      .padding(.horizontal, 14)
      composer
    }
    .frame(maxWidth: 720).frame(maxWidth: .infinity)
  }
  /// the turn a proposal stands in, as the rows are numbered
  func place(of id: Int) -> Int {
    (model.thread?.items ?? []).firstIndex { if case .proposals(let list, _) = $0 { return list.contains { $0.id == id } }; return false } ?? 0
  }

  var blank: Bool { model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
  var composer: some View {
    Group {
      if model.thread?.connected == false {
        Text("I am not connected on this server yet.").font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(14)
          .frame(maxWidth: .infinity)
          .background(look.top)
      } else {
        let ready = !blank && !model.answering
        TextField("", text: $model.draft, prompt: Text("Write to me").foregroundColor(look.faint), axis: .vertical)
          .textFieldStyle(.plain)
          .font(WFont.sans(18))
          .foregroundStyle(look.ink)
          .lineLimit(1...8)
          .focused($writing)
          // the words 20 in and 18 down; under them room for the row of buttons (12 + 42 + 12)
          .padding(.horizontal, 20).padding(.top, 18).padding(.bottom, 66)
          .frame(maxWidth: .infinity, minHeight: 116, alignment: .topLeading)
          #if os(macOS)
          .onKeyPress(.return, phases: .down) { press in
            if press.modifiers.contains(.shift) { return .ignored }
            send(); return .handled
          }
          #endif
          .overlay(alignment: .bottom) {
            HStack(spacing: 0) {
              if !reporter {
                Button { picking = true } label: {
                  WIcon(kind: .attach, size: 20).foregroundStyle(look.soft)
                    .frame(width: 42, height: 42).contentShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(model.sending || model.answering)
                .accessibilityLabel("Add files")
              }
              Spacer(minLength: 0)
              Button(action: send) {
                LineIcon.up.foregroundStyle(ready ? look.onAccent : (look.key == "night" ? Color(hex: 0x8c8076) : look.soft))
                  .frame(width: 42, height: 42)
                  .background(ready ? look.accent : look.raise, in: Circle())
              }
              .buttonStyle(FlatStyle())  // .plain greys a disabled button; the idle send button keeps its own colours
              .disabled(!ready || model.sending)
              .accessibilityLabel("Send")
            }
            .padding(12)
          }
        .background(look.pane, in: RoundedRectangle(cornerRadius: 22))
        .overlay(RoundedRectangle(cornerRadius: 22).strokeBorder(writing ? look.composeFocus : look.strongRule, lineWidth: 1))
        .shadow(color: .black.opacity(look.composeShade), radius: 12, y: 8)
        .contentShape(Rectangle())
        .onTapGesture { writing = true }
        .frame(maxWidth: 720)
        .padding(.horizontal, 14).padding(.top, 8)
        #if os(iOS)
        // on the home indicator's 34 (the mockup has 30; the project's view clips at the safe area), 12 above the edge
        // without one
        .padding(.bottom, (Self.window?.safeAreaInsets.bottom ?? 0) > 0 ? 0 : 12)
        #else
        .padding(.bottom, 16)
        #endif
        .frame(maxWidth: .infinity)
      }
    }
  }

  func send() {
    let text = model.draft
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !model.answering else { return }
    model.draft = ""
    Task {
      if !(await model.send(text)) { model.draft = text }
      await project.load()
    }
  }
}

/// what floats over the conversation's words above the box to write in: solid, with the box's stronger rule
private struct OverText: ViewModifier {
  @Environment(\.look) var look
  func body(content: Content) -> some View {
    content.background(look.solid, in: RoundedRectangle(cornerRadius: 12))
      .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(look.strongRule, lineWidth: 1))
      .contentShape(Rectangle())
  }
}

/// the steps the assistant took: one is shown as it is, many are one line in words that opens (lib/work-line.mjs). What
/// links somewhere always shows, but in Reporter, where all of it folds (`whole`)
struct StepsView: View {
  var steps: [Step]
  var line: String
  var whole: Bool
  var open: (String, String) -> Void
  @Environment(\.look) var look
  @State private var shown = false

  // a link inside this conversation (#designs-1) is no link here: the designs are just below
  // and a save of the brief is part of the work (the site's stepsHtml): only what was made stays in sight
  func quiet(_ s: Step) -> Bool { whole || s.href == nil || s.href!.hasPrefix("#") || s.href!.hasSuffix("/brief") }
  var plain: [Step] { steps.filter(quiet) }
  var linked: [Step] { steps.filter { !quiet($0) } }

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if plain.count == 1 { lines(plain) }
      if plain.count > 1 {
        Button { withAnimation(.easeOut(duration: 0.15)) { shown.toggle() } } label: {
          HStack(spacing: 8) {
            FoldMark(open: shown, color: look.faint)
            Text(line.isEmpty ? "\(plain.count) steps" : line).multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
          }
        }
        .buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
        if shown { lines(plain) }
      }
      lines(linked)
    }
  }

  func lines(_ xs: [Step]) -> some View {
    ForEach(Array(xs.enumerated()), id: \.offset) { _, s in
      if let href = s.href, let title = s.title {
        (Text(s.text + " ").foregroundStyle(look.soft) + Text(title).foregroundStyle(look.accent).underline())
          .font(WFont.sans(Size.small))
          .onTapGesture { open(href, title) }
      } else if let href = s.href, !href.hasPrefix("#") {
        // Reporter's steps: the whole line is the link
        Text(s.text).foregroundStyle(look.accent).underline().font(WFont.sans(Size.small)).fixedSize(horizontal: false, vertical: true)
          .onTapGesture { open(href, s.text) }
      } else {
        Text(s.text).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}

/// What the assistant proposed, as the site shows it: sources as one table with a box on each row, a bar over it
/// (Select all, the count, Approve, Collect); paper and story searches with Approve and Decline; a key, typed in here
/// and saved on the site's own form.
struct ProposalsView: View {
  var list: [Proposal]
  var bar: SourcesBar
  var model: ConversationModel
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  @State private var picked: Set<Int> = []
  @State private var opened = false
  /// the sources whose exact search or address is shown
  @State private var exact: Set<Int> = []
  // decided, and nothing left to collect: one line that opens (the site's foldTable)
  var folded: Bool { !sources.isEmpty && bar.ready == 0 && (waiting.isEmpty || waiting.count < sources.count) }
  var line: String { "\(bar.count ?? "\(sources.count) sources"). \(sources.contains { $0.status == "approved" } ? "Approved" : "Declined")." }
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var narrow: Bool { sizeClass == .compact }
  #else
  let narrow = false
  #endif

  // Researcher's sources, or a newsletter's: one table with one Approve
  var sources: [Proposal] { list.filter { $0.kind == "source" || $0.forStories } }
  var others: [Proposal] { list.filter { $0.kind != "source" && !$0.forStories } }
  var stories: Bool { sources.contains { $0.forStories } }
  var waiting: [Proposal] { sources.filter { $0.status == "proposed" } }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      if !others.isEmpty {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(others) { p in
            Rectangle().fill(look.rule).frame(height: 1)
            ProposalRow(p: p, model: model).padding(.vertical, 16)
          }
          Rectangle().fill(look.rule).frame(height: 1)
        }
      }
      if folded {
        Button { withAnimation(.easeOut(duration: 0.15)) { opened.toggle() } } label: { Text(line).font(WFont.sans(15)).foregroundStyle(look.soft) }.buttonStyle(.plain)
      }
      if !sources.isEmpty && (!folded || opened) { table }
    }
    // everything starts ticked; what is not wanted is unticked
    .onAppear { if waiting.count == sources.count { picked = Set(waiting.map(\.id)) } }
  }

  // ---- sources: the bar, then the rows, grouped by area
  var table: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 16) {
        if !waiting.isEmpty {
          Button { picked = picked.count == waiting.count ? [] : Set(waiting.map(\.id)) } label: {
            HStack(spacing: 8) { TickBox(on: !picked.isEmpty && picked.count == waiting.count); Text(sources.contains { $0.status == "approved" } ? "Select the rest" : "Select all") }
          }
          .buttonStyle(.plain).foregroundStyle(look.ink)
        }
        Text(bar.count ?? (sources.count == 1 ? "1 source" : "\(sources.count) sources")).foregroundStyle(look.soft)
          .frame(maxWidth: .infinity, alignment: .leading)
        if bar.ready > 0, let collect = bar.collect, picked.isEmpty, model.thread?.connected != false {
          Button("Collect \(bar.ready) approved") { Task { _ = await model.send(collect) } }
            .buttonStyle(WButton(small: true)).disabled(model.answering)
        }
      }
      .font(WFont.sans(14))
      .padding(.horizontal, 12).padding(.vertical, 8)
      .frame(minHeight: 56)
      .background(look.barSolid, in: UnevenRoundedRectangle(topLeadingRadius: 12, topTrailingRadius: 12))
      .overlay(UnevenRoundedRectangle(topLeadingRadius: 12, topTrailingRadius: 12).stroke(look.rule, lineWidth: 1))
      VStack(alignment: .leading, spacing: 0) {
        ForEach(Array(areas.enumerated()), id: \.offset) { _, group in
          if !group.0.isEmpty {
            Text(group.0).font(WFont.sans(14, .semibold)).foregroundStyle(look.ink).padding(.horizontal, 12).padding(.top, 20).padding(.bottom, 8)
          }
          ForEach(Array(group.1.enumerated()), id: \.element.id) { n, p in
            if n > 0 { Rectangle().fill(look.rule).frame(height: 1) }
            sourceRow(p)
          }
        }
      }
      .overlay(Rectangle().stroke(look.rule, lineWidth: 1))
      if !waiting.isEmpty {
        HStack(spacing: 12) {
          Button(picked.isEmpty ? "Approve" : "Approve \(picked.count)") { let ids = Array(picked); picked = []; Task { await model.approve(ids, stories: stories) } }
            .buttonStyle(WButton(small: true)).disabled(picked.isEmpty || model.answering)
          if waiting.count == sources.count {
            Button("Decline") { let ids = waiting.map(\.id); Task { await model.declineAll(ids, stories: stories) } }.buttonStyle(WButton(quiet: true, small: true))
          }
        }
        .padding(.top, 12)
      }
    }
  }

  var areas: [(String, [Proposal])] {
    var out: [(String, [Proposal])] = []
    for p in sources {
      if let i = out.firstIndex(where: { $0.0 == p.area }) { out[i].1.append(p) } else { out.append((p.area, [p])) }
    }
    return out
  }

  func sourceRow(_ p: Proposal) -> some View {
    let on = picked.contains(p.id)
    return HStack(alignment: .top, spacing: 0) {
      Group {
        if p.status == "proposed" { TickBox(on: on) }
        else if p.status == "approved" && p.missed != true { WIcon(kind: .tick, size: 18).foregroundStyle(look.soft) }
        else { Color.clear }
      }
      .frame(width: 18, height: 18).padding(.leading, 12).padding(.trailing, 12).padding(.top, 2)
      if narrow {
        VStack(alignment: .leading, spacing: 6) { what(p); why(p); state(p) }.frame(maxWidth: .infinity, alignment: .leading)
      } else {
        what(p).frame(maxWidth: .infinity, alignment: .leading).padding(.trailing, 24)
        why(p).frame(maxWidth: .infinity, alignment: .leading).padding(.trailing, 12)
        state(p).frame(width: 112, alignment: .leading)
      }
    }
    .padding(.vertical, 12).padding(.trailing, 12)
    .font(WFont.sans(14))
    .background(on ? look.raise : .clear)
    .opacity(p.status == "declined" ? 0.55 : 1)
    .contentShape(Rectangle())
    .onTapGesture { guard p.status == "proposed" else { return }; if on { picked.remove(p.id) } else { picked.insert(p.id) } }
  }

  func what(_ p: Proposal) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      if let link = p.links.first, let url = URL(string: link) {
        Link(destination: url) { Text(p.title).underline() }.font(WFont.sans(14, .medium)).foregroundStyle(look.ink)
      } else {
        Text(p.label ?? p.title).font(WFont.sans(14, .medium)).foregroundStyle(look.ink)
      }
      let about = p.kindWords ?? p.about
      if !about.isEmpty { Text(about).font(WFont.sans(13)).foregroundStyle(look.soft) }
      if let q = p.query, !q.isEmpty {
        let on = exact.contains(p.id)
        Button { if on { exact.remove(p.id) } else { exact.insert(p.id) } } label: {
          HStack(spacing: 6) { FoldMark(open: on, color: look.faint); Text(q.hasPrefix("http") ? "Address" : "Exact search") }
            .font(WFont.sans(13)).foregroundStyle(look.soft).padding(.vertical, 5).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        if on { Text(q).font(WFont.sans(13)).foregroundStyle(look.soft).textSelection(.enabled) }
      }
      if p.replaces != nil { Text("Takes the place of an earlier one once approved.").font(WFont.sans(13)).foregroundStyle(look.soft) }
    }
    .fixedSize(horizontal: false, vertical: true)
  }
  func why(_ p: Proposal) -> some View { Text(p.why).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
  func state(_ p: Proposal) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      let say = p.retired == true ? "Retired" : p.state ?? (p.status == "approved" ? "Approved" : p.status == "declined" ? "Declined" : "")
      if !say.isEmpty { Text(say) }
      if let w = p.stateWhy, !w.isEmpty { Text(w) }
    }
    .font(WFont.sans(13)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
  }
}

/// one proposal that is not a source: a paper search, a story search (Reporter) or a key, as the site's .proposal
struct ProposalRow: View {
  var p: Proposal
  var model: ConversationModel
  @Environment(\.look) var look
  @State private var key = ""
  @State private var ticked: Set<Proposal.Site> = []
  @State private var opened = false

  /// a schedule is approved in this device's time zone, so the card names it: "Pacific Time"
  static var zone: String { TimeZone.current.localizedName(for: .generic, locale: Locale(identifier: "en_US")) ?? "" }

  // decided, it is one line that opens (the site's decidedLine)
  var body: some View {
    if p.kind != "key" && p.status != "proposed" {
      VStack(alignment: .leading, spacing: 10) {
        Button { withAnimation(.easeOut(duration: 0.15)) { opened.toggle() } } label: {
          Text("\(p.title). \(p.status == "approved" ? "Approved" : "Declined").").font(WFont.sans(15)).foregroundStyle(look.soft)
        }.buttonStyle(.plain)
        if opened { card }
      }
    } else { card }
  }

  var card: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(p.takesZone == true ? "\(p.title) \(Self.zone)" : p.title).font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
      if p.kind == "search" {
        ForEach(p.lines ?? [], id: \.self) { muted($0) }
      }
      if !p.why.isEmpty { text(p.why) }
      if let d = p.detail, !d.isEmpty { text(d) }
      if let sites = p.sites { siteList(sites) }
      if p.kind == "key" { keyAsk } else if p.status == "proposed" {
        HStack(spacing: 12) {
          if let sites = p.sites {
            Button("Approve the ticked sites") { Task { await model.approveSites(p, sites.filter(ticked.contains)) } }
              .buttonStyle(WButton(small: true)).disabled(ticked.isEmpty)
          } else {
            Button("Approve") { Task { await model.decide(p, approve: true) } }.buttonStyle(WButton(small: true))
          }
          Button("Decline") { Task { await model.decide(p, approve: false) } }.buttonStyle(WButton(quiet: true, small: true))
        }
        .padding(.top, 8)
      } else { decided }
    }
  }

  func siteList(_ sites: [Proposal.Site]) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      ForEach(sites, id: \.self) { s in
        HStack(alignment: .firstTextBaseline, spacing: 10) {
          if p.status == "proposed" { TickBox(on: ticked.contains(s)).alignmentGuide(.firstTextBaseline) { $0[.bottom] - 4 } }
          Text(s.origin.replacingOccurrences(of: "https://", with: "").replacingOccurrences(of: "http://", with: "")).foregroundStyle(look.ink)
          Text(s.count).foregroundStyle(look.soft)
        }
        .font(WFont.sans(15)).contentShape(Rectangle())
        .onTapGesture { guard p.status == "proposed" else { return }; if ticked.contains(s) { ticked.remove(s) } else { ticked.insert(s) } }
        .accessibilityAddTraits(.isButton)
      }
    }
    .padding(.vertical, 6)
  }

  var decided: some View {
    Text(p.decided ?? "\(p.status == "approved" ? "Approved" : "Declined")\(p.decidedBy.map { " by \($0)" } ?? "")")
      .font(WFont.sans(15)).foregroundStyle(look.soft).padding(.top, 4)
  }

  @ViewBuilder var keyAsk: some View {
    if let u = p.unlocks, !u.isEmpty { text(u) }
    if let u = p.use { muted(u) }
    VStack(alignment: .leading, spacing: 3) {
      ForEach(Array((p.steps ?? []).enumerated()), id: \.offset) { n, s in
        HStack(alignment: .firstTextBaseline, spacing: 8) {
          Text("\(n + 1).").foregroundStyle(look.soft).monospacedDigit()
          Text(s).foregroundStyle(look.ink).fixedSize(horizontal: false, vertical: true)
        }.font(WFont.sans(Size.body))
      }
    }
    .padding(.vertical, 4)
    if let link = p.link, !link.isEmpty, let url = URL(string: link) {
      Link("\(p.service ?? "The service")'s page on it", destination: url).font(WFont.sans(15)).foregroundStyle(look.accent)
    }
    if p.status == "proposed" {
      VStack(alignment: .leading, spacing: 6) {
        Text("\(p.service ?? "") key").font(WFont.sans(15, .semibold)).foregroundStyle(look.ink)
        SecureField("", text: $key).textFieldStyle(WField())
        muted("Kept on the server for this project only. Nobody sees it again, me included; the project's settings show its last four characters.")
        HStack(spacing: 16) {
          Button("Save the key") { let k = key; key = ""; Task { await model.saveKey(p, k) } }.buttonStyle(WButton(small: true))
            .disabled(key.trimmingCharacters(in: .whitespaces).isEmpty)
          Button("Not now") { Task { await model.decide(p, approve: false) } }.buttonStyle(.plain).foregroundStyle(look.accent).underline()
        }
        .padding(.top, 6)
      }
      .padding(.top, 8)
    } else { decided }
  }

  func muted(_ s: String) -> some View { Text(s).font(WFont.sans(15)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
  func text(_ s: String) -> some View { Text(s).font(WFont.sans(Size.body)).foregroundStyle(look.ink).fixedSize(horizontal: false, vertical: true) }
}
