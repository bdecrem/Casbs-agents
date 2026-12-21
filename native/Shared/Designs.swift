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

/// The designs to choose from, in the conversation where they were made, as the site's strip (lib/views/reporter.mjs
/// conceptsHtml): each a preview of its email, its name and line, and "Start from this one"; the one in force outlined.
/// On a Mac as many 300-point columns as fit, sideways with Previous and Next; on a phone one at a time, swiped.
struct DesignsView: View {
  var list: [Design]
  var choose: (Design) -> Void
  var open: (WebRef) -> Void
  @Environment(\.look) var look
  @State private var at: Int?
  @State private var width: CGFloat = 0
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var phone: Bool { sizeClass == .compact }
  #else
  let phone = false
  #endif

  // the site: 300 wide columns 24 apart, previews 440 high showing the email 600 wide at half size; on a phone one design
  // the width of the screen, 16 apart, 480 high, the email drawn at 160% of the width and shown at 62.5%
  var gap: CGFloat { phone ? 16 : 24 }
  var column: CGFloat { phone ? max(width, 1) : 300 }
  var previewHeight: CGFloat { phone ? 480 : 440 }
  var drawWidth: CGFloat { phone ? (column * 1.6).rounded() : 600 }
  var drawHeight: CGFloat { (previewHeight / (column / drawWidth)).rounded() }
  /// how many fit side by side
  var fits: Int { phone ? 1 : max(1, Int((width + gap) / (column + gap))) }
  var first: Int { min(at ?? 0, max(0, list.count - fits)) }

  var body: some View {
    VStack(alignment: .leading, spacing: 14) {
      ScrollView(.horizontal, showsIndicators: false) {
        LazyHStack(alignment: .top, spacing: gap) {
          ForEach(Array(list.enumerated()), id: \.offset) { _, d in card(d).frame(width: column) }
        }
        .scrollTargetLayout()
      }
      .scrollTargetBehavior(.viewAligned)
      .scrollPosition(id: $at, anchor: .leading)
      if list.count > fits { nav }
    }
    .background(GeometryReader { g in Color.clear.onAppear { width = g.size.width }.onChange(of: g.size.width) { width = g.size.width } })
    .task {
      // the design in force is in view when the conversation opens (once the strip has its width)
      guard at == nil, let n = list.firstIndex(where: \.chosen) else { return }
      try? await Task.sleep(for: .milliseconds(150))
      at = n
    }
  }

  func card(_ d: Design) -> some View {
    VStack(alignment: .leading, spacing: 0) {
      Button { open(WebRef(path: d.path, title: d.name)) } label: {
        // paper with a 12 corner, as the mockup's .paper; the design in force outlined in the ink
        DesignPreview(path: d.email, drawWidth: drawWidth, drawHeight: drawHeight)
          .frame(width: column, height: previewHeight, alignment: .top)
          .clipShape(RoundedRectangle(cornerRadius: 12))
          .overlay(RoundedRectangle(cornerRadius: 12).strokeBorder(look.ink, lineWidth: 3).opacity(d.chosen ? 1 : 0))
          .contentShape(Rectangle())
      }
      .buttonStyle(.plain)
      .accessibilityLabel(d.name)
      // the mockup's .sec: the name 20 semibold in the head colour, 16 under the paper; the line in the secondary, 2 under
      // it, 16 above the button
      Text(d.name).font(WFont.sans(phone ? 20 : 17, .semibold)).tracking(phone ? -0.2 : 0).foregroundStyle(look.head).padding(.top, 16).padding(.bottom, 2)
        .fixedSize(horizontal: false, vertical: true)
      Text(d.line).font(WFont.sans(phone ? Size.body : 15)).lineSpacing(phone ? 4 : 0).foregroundStyle(look.soft).fixedSize(horizontal: false, vertical: true)
        .frame(maxHeight: .infinity, alignment: .top).padding(.bottom, 16)
      if d.chosen {
        Text(list.count == 1 ? "This is the design now." : d.chosenBy.isEmpty ? "Started from this one." : "\(d.chosenBy) started from this one.")   // a round of one is a change of design, as on the site
          .font(WFont.sans(15, .semibold)).foregroundStyle(look.ink).frame(minHeight: 36, alignment: .leading)
      } else {
        Button("Start from this one") { choose(d) }.buttonStyle(WButton(small: true))
      }
    }
  }

  /// which designs are in view: "1 of 4", "1 and 2 of 4", "1 to 3 of 4"
  var showing: String {
    let a = first + 1, b = min(list.count, first + fits)
    return a == b ? "\(a) of \(list.count)" : b == a + 1 ? "\(a) and \(b) of \(list.count)" : "\(a) to \(b) of \(list.count)"
  }

  var nav: some View {
    HStack(spacing: 12) {
      Button("Previous") { withAnimation { at = max(0, first - fits) } }.buttonStyle(WButton(quiet: true, small: true)).disabled(first == 0)
      if phone { Spacer(minLength: 0) }
      Text(showing).font(WFont.sans(phone ? Size.body : 14)).foregroundStyle(look.soft).frame(minWidth: 100).multilineTextAlignment(.center)
      if phone { Spacer(minLength: 0) }
      Button("Next") { withAnimation { at = min(list.count - fits, first + fits) } }.buttonStyle(WButton(quiet: true, small: true)).disabled(first + fits >= list.count)
    }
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
