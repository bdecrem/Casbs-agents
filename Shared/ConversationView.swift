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
  @State private var draft = ""
  @State private var picking = false
  @FocusState private var writing: Bool

  var info: ProjectInfo? { project.info }
  var empty: Bool { (model.thread?.items.isEmpty ?? true) && model.live == nil }
  var planWaiting: Bool { (info?.plan.isEmpty == false) && info?.planStatus != "signed" && model.cid != nil && model.live == nil }

  var body: some View {
    VStack(spacing: 0) {
      ScrollViewReader { reader in
        ScrollView {
          VStack(alignment: .leading, spacing: 18) {
            if empty { start } else {
              ForEach(Array((model.thread?.items ?? []).enumerated()), id: \.offset) { _, item in row(item) }
              if planWaiting, let plan = info?.plan { planCard(plan) }
              if let live = model.live { liveAnswer(live) }
            }
            if let p = model.problem { Text(p).font(WFont.sans(Size.small)).foregroundStyle(look.error) }
            Color.clear.frame(height: 1).id("end")
          }
          .frame(maxWidth: 720, alignment: .leading)
          .padding(.horizontal, 20).padding(.vertical, 20)
          .frame(maxWidth: .infinity)
        }
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: model.thread?.items.count) { withAnimation { reader.scrollTo("end", anchor: .bottom) } }
        .onChange(of: model.live) { reader.scrollTo("end", anchor: .bottom) }
        .onAppear { reader.scrollTo("end", anchor: .bottom) }
      }
      composer
    }
    .task(id: model.cid) { await model.load() }
    .fileImporter(isPresented: $picking, allowedContentTypes: [.pdf, .commaSeparatedText, .tabSeparatedText, UTType(filenameExtension: "xlsx") ?? .data], allowsMultipleSelection: true) { r in
      if case .success(let urls) = r { Task { await model.upload(urls) } }
    }
  }

  // ---- before the first message
  var start: some View {
    VStack(alignment: .leading, spacing: 12) {
      Text((info?.conversations.count ?? 0) > 1 ? "New conversation" : info?.project.type == "reporter" ? "What should the newsletter be?" : "What do you want to find out?")
        .font(WFont.sans(Size.title, .semibold)).foregroundStyle(look.ink)
      if (info?.conversations.count ?? 0) <= 1 && info?.project.type != "reporter" {
        Text("Welcome to the Workshop! I would love to help you get some research done. As a starting point, just brain dump your project idea along with whatever material you already have. Then I will ask you questions until I have a shape of a plan for you, and then we will edit that plan.")
          .font(WFont.sans(Size.body)).foregroundStyle(look.soft).lineSpacing(4).fixedSize(horizontal: false, vertical: true)
      }
    }
    .padding(.top, 40)
  }

  // ---- one turn
  @ViewBuilder func row(_ item: Item) -> some View {
    switch item {
    case .person(_, let who, let text):
      VStack(alignment: .trailing, spacing: 4) {
        Text(who).font(WFont.sans(Size.tiny, .medium)).foregroundStyle(look.soft)
        Text(text).font(WFont.sans(Size.body)).foregroundStyle(look.ink).lineSpacing(3).textSelection(.enabled)
          .padding(.horizontal, 16).padding(.vertical, 12)
          .background(look.raise, in: RoundedRectangle(cornerRadius: 3))
      }
      .frame(maxWidth: .infinity, alignment: .trailing)
      .padding(.leading, 40)
    case .answer(let text):
      MarkdownView(text: text).environment(\.openURL, OpenURLAction { url in follow(url) })
    case .steps(let steps):
      StepsView(steps: steps, open: { open(WebRef(path: $0, title: $1)) })
    case .event(let text):
      Text(text).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
    case .error(let text):
      Text(text).font(WFont.sans(Size.small)).foregroundStyle(look.error).fixedSize(horizontal: false, vertical: true)
    case .proposals(let list):
      ProposalsView(list: list, model: model, openOnSite: { id in open(WebRef(path: "\(model.thread?.path ?? project.path)#source-\(id)", title: "Conversation")) })
    case .made(let made):
      MadeView(made: made, open: open)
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

  // ---- the plan waiting for approval, whole, with its button (the site's plan card)
  func planCard(_ plan: String) -> some View {
    VStack(alignment: .leading, spacing: 14) {
      Text("Proposed plan").font(WFont.sans(Size.heading, .semibold)).foregroundStyle(Look.paperInk)
      MarkdownView(text: plan, size: Size.body, paper: true)
      HStack(spacing: 14) {
        Button("Approve and start") { Task { await model.signPlan(); await project.load() } }.buttonStyle(WButton(small: true))
        Button("Ask for a change") { draft = "Please change the plan: "; writing = true }
          .buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft).underline()
      }
    }
    .padding(20)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Look.paper, in: RoundedRectangle(cornerRadius: 4))
    .environment(\.look, .light)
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

  // ---- the box to write in, pinned to the bottom
  var composer: some View {
    VStack(spacing: 0) {
      Rectangle().fill(look.rule).frame(height: 1)
      if model.thread?.connected == false {
        Text("I am not connected on this server yet.").font(WFont.sans(Size.small)).foregroundStyle(look.soft).padding(14)
      } else {
        VStack(alignment: .leading, spacing: 8) {
          TextField(empty ? (info?.project.type == "reporter" ? "Describe the newsletter" : "Describe your project") : "Write to me", text: $draft, axis: .vertical)
            .textFieldStyle(.plain)
            .font(WFont.sans(Size.body))
            .foregroundStyle(look.ink)
            .lineLimit(1...8)
            .focused($writing)
            .onSubmit(send)
            #if os(macOS)
            .onKeyPress(.return, phases: .down) { press in
              if press.modifiers.contains(.shift) { return .ignored }
              send(); return .handled
            }
            #endif
          HStack {
            Button { picking = true } label: { Label("Add files", systemImage: "plus") }
              .buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
              .disabled(model.sending || model.answering)
            Spacer()
            Button(action: send) {
              Image(systemName: model.sending ? "ellipsis" : "arrow.up").font(.system(size: 15, weight: .semibold))
                .frame(width: 32, height: 32)
                .foregroundStyle(look.onAccent)
                .background(look.accent, in: Circle())
            }
            .buttonStyle(.plain)
            .disabled(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.sending || model.answering)
            .opacity(draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty || model.answering ? 0.45 : 1)
            .accessibilityLabel("Send")
          }
        }
        .padding(12)
        .background(look.field, in: RoundedRectangle(cornerRadius: 10))
        .overlay(RoundedRectangle(cornerRadius: 10).stroke(writing ? look.soft : look.fieldLine, lineWidth: 1))
        .frame(maxWidth: 720)
        .padding(.horizontal, 16).padding(.vertical, 12)
        .frame(maxWidth: .infinity)
      }
    }
  }

  func send() {
    let text = draft
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty, !model.answering else { return }
    draft = ""
    Task {
      if !(await model.send(text)) { draft = text }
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

  var plain: [Step] { steps.filter { $0.href == nil } }
  var linked: [Step] { steps.filter { $0.href != nil } }

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if plain.count > 3 {
        Button { withAnimation(.easeOut(duration: 0.15)) { shown.toggle() } } label: {
          HStack(spacing: 4) {
            Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).rotationEffect(.degrees(shown ? 90 : 0))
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
      } else {
        Text(s.text).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
      }
    }
  }
}

/// What the assistant proposed: sources as one list with a box on each row and one button for all that are ticked;
/// a paper search with Approve and Decline; a key, which is typed on the site's own form.
struct ProposalsView: View {
  var list: [Proposal]
  var model: ConversationModel
  var openOnSite: (Int) -> Void
  @Environment(\.look) var look
  @State private var picked: Set<Int> = []

  var sources: [Proposal] { list.filter { $0.kind == "source" } }
  var others: [Proposal] { list.filter { $0.kind != "source" } }
  var open: [Proposal] { sources.filter { $0.status == "proposed" } }

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      if !sources.isEmpty { sourceList }
      ForEach(others) { p in other(p) }
    }
  }

  var sourceList: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack {
        Text(sources.count == 1 ? "1 source" : "\(sources.count) sources").font(WFont.sans(Size.small, .medium)).foregroundStyle(look.soft)
        Spacer()
        if !open.isEmpty {
          Button(picked.count == open.count ? "Clear" : "Select all") { picked = picked.count == open.count ? [] : Set(open.map(\.id)) }
            .buttonStyle(.plain).font(WFont.sans(Size.small)).foregroundStyle(look.soft)
          Button(picked.isEmpty ? "Approve selected" : "Approve \(picked.count)") { let ids = Array(picked); picked = []; Task { await model.approve(ids) } }
            .buttonStyle(WButton(small: true)).disabled(picked.isEmpty)
        }
      }
      .padding(.bottom, 10)
      ForEach(sources) { p in
        Rectangle().fill(look.rule).frame(height: 1)
        HStack(alignment: .top, spacing: 12) {
          if p.status == "proposed" {
            Button { if picked.contains(p.id) { picked.remove(p.id) } else { picked.insert(p.id) } } label: {
              Image(systemName: picked.contains(p.id) ? "checkmark.square.fill" : "square").font(.system(size: 18)).foregroundStyle(picked.contains(p.id) ? look.accent : look.soft)
            }
            .buttonStyle(.plain).accessibilityLabel(p.title)
          } else {
            Image(systemName: p.status == "approved" ? "checkmark" : "xmark").font(.system(size: 13, weight: .semibold)).foregroundStyle(look.soft).frame(width: 18)
          }
          VStack(alignment: .leading, spacing: 3) {
            if let link = p.links.first, let url = URL(string: link) {
              Link(p.title, destination: url).font(WFont.sans(Size.body, .medium)).foregroundStyle(look.ink)
            } else {
              Text(p.title).font(WFont.sans(Size.body, .medium)).foregroundStyle(look.ink)
            }
            if !p.about.isEmpty { Text(p.about).font(WFont.sans(Size.tiny)).foregroundStyle(look.soft) }
            if !p.why.isEmpty { Text(p.why).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
            if p.status != "proposed" { Text(p.status == "approved" ? "Approved" : "Declined").font(WFont.sans(Size.tiny, .medium)).foregroundStyle(look.faint) }
          }
          Spacer(minLength: 0)
        }
        .padding(.vertical, 10)
      }
    }
  }

  func other(_ p: Proposal) -> some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(p.title).font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
      if !p.why.isEmpty { Text(p.why).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
      if p.kind == "key", let steps = p.steps, !steps.isEmpty {
        VStack(alignment: .leading, spacing: 3) {
          ForEach(Array(steps.enumerated()), id: \.offset) { n, s in Text("\(n + 1). \(s)").font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
        }
      }
      if p.status == "proposed" {
        HStack(spacing: 10) {
          if p.kind == "key" {
            Button("Add the key") { openOnSite(p.id) }.buttonStyle(WButton(small: true))
          } else {
            Button("Approve") { Task { await model.decide(p.id, approve: true) } }.buttonStyle(WButton(small: true))
          }
          Button(p.kind == "key" ? "Not now" : "Decline") { Task { await model.decide(p.id, approve: false) } }.buttonStyle(WButton(quiet: true, small: true))
        }
      } else {
        Text("\(p.status == "approved" ? (p.kind == "key" ? "Key added" : "Approved") : (p.kind == "key" ? "Not now" : "Declined"))\(p.decidedBy.map { " by \($0)" } ?? "")")
          .font(WFont.sans(Size.tiny, .medium)).foregroundStyle(look.faint)
      }
    }
    .padding(16)
    .overlay(RoundedRectangle(cornerRadius: 6).stroke(look.rule, lineWidth: 1))
  }
}
