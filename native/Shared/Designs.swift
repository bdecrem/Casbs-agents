import SwiftUI
import WebKit

#if os(macOS)
typealias PlatformImage = NSImage
extension Image { init(platform i: NSImage) { self.init(nsImage: i) } }
#else
typealias PlatformImage = UIImage
extension Image { init(platform i: UIImage) { self.init(uiImage: i) } }
#endif

/// The first screen of a design's email, as a picture: the page is drawn in a web view that is never shown (as wide as
/// the site draws it in its frame) and photographed. A picture, not a live page, so the strip scrolls and swipes like any
/// other row and nothing in it can be clicked by mistake.
@MainActor
final class DesignShots {
  static let shared = DesignShots()
  private var done: [String: PlatformImage] = [:]
  private var running: [String: Task<PlatformImage?, Never>] = [:]

  func cached(_ path: String, width: CGFloat, height: CGFloat) -> PlatformImage? { done[key(path, width, height)] }
  private func key(_ p: String, _ w: CGFloat, _ h: CGFloat) -> String { "\(p)|\(Int(w))|\(Int(h))" }

  /// the email at `path`, laid out `width` wide, its top `height` points
  func image(_ path: String, width: CGFloat, height: CGFloat) async -> PlatformImage? {
    let k = key(path, width, height)
    if let i = done[k] { return i }
    if let t = running[k] { return await t.value }
    let t = Task<PlatformImage?, Never> { await self.draw(path, width, height) }
    running[k] = t
    let i = await t.value
    running[k] = nil
    if let i { done[k] = i }
    return i
  }

  func forget() { done = [:] }

  private func draw(_ path: String, _ w: CGFloat, _ h: CGFloat) async -> PlatformImage? {
    await WebStore.sync()
    let view = WKWebView(frame: CGRect(x: 0, y: 0, width: w, height: h), configuration: webConfig())
    let wait = LoadWait()
    view.navigationDelegate = wait
    #if os(macOS)
    let holder = NSWindow(contentRect: NSRect(x: -20_000, y: -20_000, width: w, height: h), styleMask: [.borderless], backing: .buffered, defer: false)
    holder.isReleasedWhenClosed = false
    holder.contentView = view
    defer { holder.contentView = nil; holder.close() }
    #else
    // a web view draws only inside a window: it is put far off the screen's edge, where nothing shows
    guard let window = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).flatMap(\.windows).first else { return nil }
    view.frame = CGRect(x: -w - 4_000, y: 0, width: w, height: h)
    view.isUserInteractionEnabled = false
    // the page is a picture, not a screen: no room at its top for the phone's clock (a white band over every design)
    view.scrollView.contentInsetAdjustmentBehavior = .never
    window.addSubview(view)
    defer { view.removeFromSuperview() }
    #endif
    let ok = await withCheckedContinuation { (c: CheckedContinuation<Bool, Never>) in
      wait.done = { c.resume(returning: $0) }
      if Demo.on { view.loadHTMLString(Demo.email(path), baseURL: nil) } else { view.load(URLRequest(url: WorkshopAPI.shared.url(path))) }
    }
    guard ok else { return nil }
    // the fonts and the pictures in the email
    try? await Task.sleep(for: .milliseconds(450))
    let config = WKSnapshotConfiguration()
    config.rect = CGRect(x: 0, y: 0, width: w, height: h)
    return try? await view.takeSnapshot(configuration: config)
  }

  private final class LoadWait: NSObject, WKNavigationDelegate {
    var done: ((Bool) -> Void)?
    func finish(_ ok: Bool) { let d = done; done = nil; d?(ok) }
    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { finish(true) }
    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { finish(false) }
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) { finish(false) }
  }
}

/// The designs in the conversation, as the site draws them (lib/views/designs.mjs): five small, the one looked at large,
/// one button with its name. Once one is chosen it is a line, "Press. Chosen.", and Change brings the five back.
struct DesignsView: View {
  var list: [Design]
  var current: Bool
  var pick: String
  /// what they are shown with, when it is not the person's own edition
  var note = ""
  var choose: (Design) -> Void
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  @State private var at: Int?
  @State private var again = false

  var chosen: Design? { list.first(where: \.chosen) }
  var shown: Design? { list.first { $0.id == at } ?? chosen ?? list.first { $0.name == pick } ?? list.first }
  /// a choice nobody has made yet, or a change of design just made (a round of one)
  var whole: Bool { current && (list.count == 1 ? chosen != nil : !list.contains { !$0.chosenBy.isEmpty }) }

  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      if !whole { line }
      if whole || again { picker }
    }
    .frame(maxWidth: 680, alignment: .leading)
    .onChange(of: chosen?.id) { again = false; at = nil }
  }

  var line: some View {
    HStack(spacing: 12) {
      if let d = chosen ?? list.first(where: { !$0.chosenBy.isEmpty }) ?? list.first { thumb(d, width: 48, height: 60, radius: 4) }
      Text(chosen.map { "\($0.name). Chosen." } ?? (list.count == 1 ? "\(list[0].name), an earlier version." : "\(list.count) designs."))
        .font(WFont.sans(Size.body, .semibold)).foregroundStyle(look.ink)
      Button(again ? "Close" : chosen == nil ? "Show" : "Change") { again.toggle() }.buttonStyle(WButton(quiet: true, small: true))
    }
  }

  var picker: some View {
    VStack(alignment: .leading, spacing: 16) {
      if list.count > 1 {
        ScrollView(.horizontal, showsIndicators: false) {
          HStack(alignment: .top, spacing: 16) {
            ForEach(list) { d in
              let on = d.id == shown?.id
              Button { at = d.id } label: {
                VStack(alignment: .leading, spacing: 8) {
                  thumb(d, width: 120, height: 150, radius: 6)
                    .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(look.ink, lineWidth: 3).opacity(on ? 1 : 0))
                  Text(d.name).font(WFont.sans(15, on ? .semibold : .regular)).foregroundStyle(on ? look.ink : look.soft)
                }
                .contentShape(Rectangle())
              }
              .buttonStyle(.plain)
              .accessibilityLabel(d.name)
              .accessibilityAddTraits(on ? .isSelected : [])
            }
          }
        }
      }
      if let d = shown {
        EmailShot(path: d.email, label: "\(d.name), full size") { open(WebRef(path: d.path, title: d.name)) }
        Text(d.line).font(WFont.sans(15)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
        if d.chosen { Text("This is the design now.").font(WFont.sans(15, .semibold)).foregroundStyle(look.ink) }
        else { Button("Use \(d.name)") { choose(d) }.buttonStyle(WButton(small: true)) }
      }
      if list.count > 1, !note.isEmpty { Text(note).font(WFont.sans(15)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
    }
  }

  func thumb(_ d: Design, width: CGFloat, height: CGFloat, radius: CGFloat) -> some View {
    DesignPreview(path: d.email, drawWidth: 600, drawHeight: 750)
      .frame(width: width, height: height, alignment: .top)
      .clipShape(RoundedRectangle(cornerRadius: radius))
  }
}

/// the first screen of an email as wide as the conversation, opening the whole of it
struct EmailShot: View {
  var path: String
  var label: String
  var open: () -> Void
  @State private var width: CGFloat = 0
  var body: some View {
    Button(action: open) {
      ZStack(alignment: .top) {
        Color.white
        if width > 0 { DesignPreview(path: path, drawWidth: max(width, 375).rounded(), drawHeight: (max(width, 375) * 480 / width).rounded()).frame(width: width, height: 480, alignment: .top) }
      }
      .frame(height: 480)
      .clipShape(RoundedRectangle(cornerRadius: 12))
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(label)
    .background(GeometryReader { g in Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { width = g.size.width } })
  }
}

/// the newest draft, where it was written, with its thumbs working (LiveEmail.swift); asked for changes, the next one
/// takes its place
struct DraftView: View {
  var draft: Draft
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  var body: some View {
    let go = { open(WebRef(path: draft.path, title: "Edition \(draft.n)")) }
    VStack(alignment: .leading, spacing: 12) {
      // the site's .draft-frame: 62% of the height, 420 at least
      LiveEmail(path: "\(draft.email)?v=\(draft.version)", label: "Edition \(draft.n)")
        .id("\(draft.n) \(draft.version)")
        .containerRelativeFrame(.vertical) { h, _ in max(420, h * 0.62) }
        .clipShape(RoundedRectangle(cornerRadius: 12))
      if let line = draft.line { Text(line).font(WFont.sans(Size.small)).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true) }
      Button("Read edition \(draft.n)", action: go).buttonStyle(WButton(quiet: true, small: true))
    }
    .frame(maxWidth: 680, alignment: .leading)
  }
}

/// the top of one email, scaled to the card's width; white while it is being drawn
struct DesignPreview: View {
  var path: String
  var drawWidth: CGFloat
  var drawHeight: CGFloat
  @State private var image: PlatformImage?
  var body: some View {
    ZStack(alignment: .top) {
      Color.white
      if let image { Image(platform: image).resizable().scaledToFill() }
    }
    .task(id: "\(path)|\(drawWidth)") {
      image = DesignShots.shared.cached(path, width: drawWidth, height: drawHeight)
      if image == nil { image = await DesignShots.shared.image(path, width: drawWidth, height: drawHeight) }
    }
  }
}
