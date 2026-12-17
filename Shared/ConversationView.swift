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
  @State private var picking = false
  @FocusState private var writing: Bool

  var info: ProjectInfo? { project.info }
  var reporter: Bool { info?.project.type == "reporter" }
  var empty: Bool { (model.thread?.items.isEmpty ?? true) && model.live == nil }
  var planWaiting: Bool { (info?.plan.isEmpty == false) && info?.planStatus != "signed" && model.cid != nil && model.live == nil && !reporter }
  var say: [String: String] { info?.say ?? ["question": "I want to talk about the question", "plan": "I want to talk about the plan", "change": "Please change the plan:"] }

  var body: some View {
    VStack(spacing: 0) {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 24) {
            if empty { start } else {
              ForEach(Array((model.thread?.items ?? []).enumerated()), id: \.offset) { _, item in row(item) }
              if planWaiting, let plan = info?.plan { planCard(plan) }
              if let live = model.live { liveAnswer(live) }
            }
            if let p = model.problem { Text(p).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
            Color.clear.frame(height: 1).id("end")
          }
          .frame(maxWidth: 720, alignment: .leading)
          .padding(.horizontal, 20).padding(.vertical, 24)
          .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: model.thread?.items.count) { withAnimation { reader.scrollTo("end", anchor: .bottom) } }
        .onChange(of: model.live) { reader.scrollTo("end", anchor: .bottom) }
        .onAppear { reader.scrollTo("end", anchor: .bottom) }
        .onChange(of: model.thread?.items.count) {
          // pictures in the simulator, against a local Workshop only: -WorkshopAt designs scrolls to the designs
          if ["localhost", "127.0.0.1"].contains(WorkshopAPI.shared.base.host ?? ""), let at = UserDefaults.standard.string(forKey: "WorkshopAt") {
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { reader.scrollTo(at, anchor: .top) }
          }
        }
      }
      composer
    }
    .task(id: model.cid) { await model.load() }
    .onChange(of: model.focusAsked) { writing = true }
    .fileImporter(isPresented: $picking, allowedContentTypes: [.pdf, .commaSeparatedText, .tabSeparatedText, UTType(filenameExtension: "xlsx") ?? .data], allowsMultipleSelection: true) { r in
      if case .success(let urls) = r { Task { await model.upload(urls) } }
    }
  }

  // ---- before the first message: Researcher asks what to find out; Reporter greets as its first message
  @ViewBuilder var start: some View {
    if reporter {
      MarkdownView(text: info?.greeting ?? "What is the newsletter about, and who will read it?")
    } else {
      VStack(alignment: .leading, spacing: 12) {
        Text((info?.conversations.count ?? 0) > 1 ? "New conversation" : "What do you want to find out?")
          .font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink)
        if (info?.conversations.count ?? 0) <= 1 {
          Text("Welcome to the Workshop! I would love to help you get some research done. As a starting point, just brain dump your project idea along with whatever material you already have. Then I will ask you questions until I have a shape of a plan for you, and then we will edit that plan.")
            .font(WFont.sans(Size.body)).foregroundStyle(look.soft).lineSpacing(4).fixedSize(horizontal: false, vertical: true)
        }
      }
      .padding(.top, 40)
    }
  }

  // ---- one turn
  @ViewBuilder func row(_ item: Item) -> some View {
    switch item {
    case .person(_, let who, let text):
      VStack(alignment: .trailing, spacing: 4) {
        Text(who).font(WFont.sans(13, .medium)).foregroundStyle(look.soft)
        Text(text).font(WFont.sans(Size.body)).foregroundStyle(look.ink).lineSpacing(3).textSelection(.enabled)
          .padding(.horizontal, 16).padding(.vertical, 12)
          .background(look.raise, in: RoundedRectangle(cornerRadius: 16))
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
      .padding(.leading, 60)
    case .answer(let text):
      MarkdownView(text: text).environment(\.openURL, OpenURLAction { url in follow(url) })
    case .steps(let steps):
      StepsView(steps: steps, open: { open(WebRef(path: $0, title: $1)) })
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
    case .designs(_, let list):
      DesignsView(list: list, choose: { d in Task { await model.choose(d) } }, open: open).id("designs")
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

  // ---- the plan waiting for approval, whole, with its button (the site's .plan-card: raised, a rule, 12 round)
  func planCard(_ plan: String) -> some View {
    VStack(alignment: .leading, spacing: 16) {
      Text("Proposed plan").font(WFont.sans(17, .semibold)).foregroundStyle(look.ink)
      MarkdownView(text: plan, size: Size.body)
      HStack(spacing: 20) {
        Button(model.thread?.waiting == true || model.thread?.connected == false ? "Approve plan" : "Approve and start") { Task { await model.signPlan(); await project.load() } }
          .buttonStyle(WButton(small: true))
        Button("Ask for a change") { model.say(say["change"] ?? "Please change the plan:") }
          .buttonStyle(.plain).font(WFont.sans(Size.body)).foregroundStyle(look.accent).underline()
      }
      .padding(.top, 8)
    }
    .padding(24)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(look.raise, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(look.rule, lineWidth: 1))
  }

  // ---- the answer being written
  func liveAnswer(_ live: Live) -> some View {
    VStack(alignment: .leading, spacing: 10) {
      if !live.steps.isEmpty { StepsView(steps: live.steps.map { Step(text: $0) }, open: { _, _ in }) }
      if !live.text.isEmpty { MarkdownView(text: live.text) }
      if let e = live.error { Text(e).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
      HStack(spacing: 8) {
        ProgressView().controlSize(.small)
        Text(live.by == "you" ? "I am answering." : "I am answering \(live.by).").font(WFont.sans(Size.small)).foregroundStyle(look.soft)
      }
    }
  }

  // ---- the box to write in, pinned to the bottom (the site's .composer: 18 round, a soft line, a shadow; the send button
  // a 36 square, 12 round, in the accent once there is something to send)
  var blank: Bool { model.draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
  var composer: some View {
    Group {
      if model.thread?.connected == false {
        Text("I am not connected on this server yet.").font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(14)
          .frame(maxWidth: .infinity)
      } else {
        VStack(alignment: .leading, spacing: 0) {
          TextField(empty ? (reporter ? "Describe the newsletter" : "Describe your project") : "Write to me", text: $model.draft, axis: .vertical)
            .textFieldStyle(.plain)
            .font(WFont.sans(16))
            .foregroundStyle(look.ink)
            .lineLimit(1...10)
            .focused($writing)
            .padding(.horizontal, 12).padding(.vertical, 10)
            .frame(minHeight: 44, alignment: .topLeading)
            #if os(macOS)
            .onKeyPress(.return, phases: .down) { press in
              if press.modifiers.contains(.shift) { return .ignored }
              send(); return .handled
            }
            #endif
          HStack(spacing: 0) {
            if !reporter {
              Button { picking = true } label: {
                HStack(spacing: 6) { WIcon(kind: .attach, size: 18); Text("Add files") }
                  .font(WFont.sans(14)).foregroundStyle(look.soft)
                  .padding(.leading, 8).padding(.trailing, 12).frame(height: 36).contentShape(Rectangle())
              }
              .buttonStyle(.plain)
              .disabled(model.sending || model.answering)
            }
            Spacer(minLength: 0)
            Button(action: send) {
              WIcon(kind: .send, size: 20)
                .frame(width: 36, height: 36)
                .foregroundStyle(blank || model.answering ? look.soft : look.onAccent)
                .background(blank || model.answering ? look.raise : look.accent, in: RoundedRectangle(cornerRadius: 12))
            }
            .buttonStyle(.plain)
            .disabled(blank || model.sending || model.answering)
            .accessibilityLabel("Send")
          }
        }
        .padding(6)
        .background(look.composeBg, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(writing ? look.composeFocus : look.composeLine, lineWidth: 1))
        .shadow(color: .black.opacity(look.composeShade), radius: 12, y: 8)
        .contentShape(Rectangle())
        .onTapGesture { writing = true }
        .frame(maxWidth: 720)
        .padding(.horizontal, 16).padding(.top, 8).padding(.bottom, 16)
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

/// the steps the assistant took, in one line that opens when there are many; what links somewhere always shows
struct StepsView: View {
  var steps: [Step]
  var open: (String, String) -> Void
  @Environment(\.look) var look
  @State private var shown = false

  // a link inside this conversation (#designs-1) is no link here: the designs are just below
  var plain: [Step] { steps.filter { $0.href == nil || $0.href!.hasPrefix("#") } }
  var linked: [Step] { steps.filter { $0.href != nil && !$0.href!.hasPrefix("#") } }

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if plain.count > 3 {
        Button { withAnimation(.easeOut(duration: 0.15)) { shown.toggle() } } label: {
          HStack(spacing: 8) {
            FoldMark(open: shown, color: look.faint)
            Text("\(plain.count) steps")
          }
        }
        .buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
        if shown { lines(plain) }
      } else { lines(plain) }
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
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var narrow: Bool { sizeClass == .compact }
  #else
  let narrow = false
  #endif

  var sources: [Proposal] { list.filter { $0.kind == "source" } }
  var others: [Proposal] { list.filter { $0.kind != "source" } }
  var waiting: [Proposal] { sources.filter { $0.status == "proposed" } }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      if !sources.isEmpty { table }
      if !others.isEmpty {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(others) { p in
            Rectangle().fill(look.rule).frame(height: 1)
            ProposalRow(p: p, model: model).padding(.vertical, 16)
          }
          Rectangle().fill(look.rule).frame(height: 1)
        }
      }
    }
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
        } else if !waiting.isEmpty {
          Button(picked.isEmpty ? "Approve selected" : "Approve \(picked.count)") { let ids = Array(picked); picked = []; Task { await model.approve(ids) } }
            .buttonStyle(WButton(small: true)).disabled(picked.isEmpty)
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
        Text(p.title).font(WFont.sans(14, .medium)).foregroundStyle(look.ink)
      }
      if !p.about.isEmpty { Text(p.about).font(WFont.sans(13)).foregroundStyle(look.soft) }
    }
    .fixedSize(horizontal: false, vertical: true)
  }
  func why(_ p: Proposal) -> some View { Text(p.why).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
  func state(_ p: Proposal) -> some View {
    VStack(alignment: .leading, spacing: 2) {
      let say = p.state ?? (p.status == "approved" ? "Approved" : p.status == "declined" ? "Declined" : "")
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

  var body: some View {
    VStack(alignment: .leading, spacing: 4) {
      Text(p.kind == "search" && p.label != nil ? p.label! : p.title).font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
      if let service = p.serviceName {
        muted("\(service): \(p.query ?? "")")
      } else if p.kind == "search" {
        ForEach(p.lines ?? [], id: \.self) { muted($0) }
      }
      if !p.why.isEmpty { text(p.why) }
      if p.replaces != nil { muted("Takes the place of an earlier search once approved.") }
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
