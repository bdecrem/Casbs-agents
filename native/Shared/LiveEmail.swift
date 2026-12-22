import SwiftUI
import WebKit

/// A draft newsletter in the conversation, live, as the site has it (lib/views/reporter.mjs draftHtml): it scrolls in its
/// frame, its links open in the browser, and the thumbs up and down under each story are saved where they are pressed.
/// The thumbs are the site's own: the email's one script (lib/reporter/votes.mjs FRAME_SCRIPT) tells the page around it
/// which was pressed, and shows what that page answers. Here the page around it is the few lines below, and the app
/// sends the vote with its own session.
struct LiveEmail: View {
  var path: String
  var label: String
  @State private var ready = false
  var body: some View {
    ZStack {
      Color.white
      if ready { LiveEmailWeb(path: path).accessibilityLabel(label) }
    }
    .task { await WebStore.sync(); ready = true }
  }
}

@MainActor
final class LiveEmailKeeper: NSObject, WKScriptMessageHandler {
  let links = WebCoordinator()
  weak var view: WKWebView?

  static func page(_ path: String) -> String {
    let src = path.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "\"", with: "&quot;")
    return """
    <!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body{margin:0;height:100%;background:#fff}iframe{display:block;border:0;width:100%;height:100%}</style>
    <iframe src="\(src)" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox"></iframe>
    <script>addEventListener('message', e => {
      if (e.source === document.querySelector('iframe').contentWindow && e.data && e.data.vote) webkit.messageHandlers.vote.postMessage(e.data.vote)
    })</script>
    """
  }

  func make(_ view: WKWebView, _ path: String) {
    self.view = view
    view.navigationDelegate = links
    view.uiDelegate = links
    view.loadHTMLString(Self.page(path), baseURL: WorkshopAPI.shared.base)
  }

  func config() -> WKWebViewConfiguration {
    let c = webConfig()
    c.userContentController.add(self, name: "vote")
    #if os(macOS)
    // where the newsletter is scrolled to, so the wheel goes on to the conversation at its ends (EmailWebView)
    c.userContentController.addUserScript(WKUserScript(source: """
    if (parent !== window) {
      const say = () => { const d = document.scrollingElement; if (d) webkit.messageHandlers.ends.postMessage([d.scrollTop <= 1, d.scrollTop + innerHeight >= d.scrollHeight - 1]) }
      addEventListener('scroll', say, { passive: true }); addEventListener('resize', say); addEventListener('load', say); say()
    }
    """, injectionTime: .atDocumentEnd, forMainFrameOnly: false, in: .defaultClient))
    c.userContentController.add(self, contentWorld: .defaultClient, name: "ends")
    #else
    // On a phone the newsletter gets its whole height and the page around it scrolls: a finger at the end of a frame
    // that scrolls by itself never moves the conversation, at the end of the page it does.
    c.userContentController.addUserScript(WKUserScript(source: """
    if (parent !== window) {
      const say = () => webkit.messageHandlers.height.postMessage(Math.ceil(Math.max(document.documentElement.getBoundingClientRect().height, document.body.scrollHeight)))
      new ResizeObserver(say).observe(document.body); addEventListener('load', say); say()
    }
    """, injectionTime: .atDocumentEnd, forMainFrameOnly: false, in: .defaultClient))
    c.userContentController.add(self, contentWorld: .defaultClient, name: "height")
    #endif
    return c
  }

  func userContentController(_ c: WKUserContentController, didReceive message: WKScriptMessage) {
    #if os(macOS)
    if message.name == "ends" {
      if let ends = message.body as? [Bool], ends.count == 2, let v = view as? EmailWebView { v.atTop = ends[0]; v.atEnd = ends[1] }
      return
    }
    #else
    if message.name == "height" {
      if let h = message.body as? Int, h > 0 { view?.evaluateJavaScript("document.querySelector('iframe').style.height = '\(h)px'") }
      return
    }
    #endif
    guard message.frameInfo.isMainFrame, let said = message.body as? [String: Any],
          let ref = said["ref"] as? String, ref.range(of: #"^[\w.-]+$"#, options: .regularExpression) != nil,
          let vote = said["vote"] as? String else { return }
    Task {
      guard let (data, _) = try? await WorkshopAPI.shared.post("/vote/\(ref)", [("vote", vote), ("reason", said["reason"] as? String ?? "")]),
            let voted = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return }
      _ = try? await view?.callAsyncJavaScript("document.querySelector('iframe').contentWindow.postMessage({ voted }, '*')", arguments: ["voted": voted], contentWorld: .page)
    }
  }
}

#if os(macOS)
/// The wheel scrolls the newsletter, and the conversation once the newsletter is at its top or end, as a frame on the
/// site does. A gesture stays with the one it started on.
final class EmailWebView: WKWebView {
  var atTop = true, atEnd = false
  private var passing = false
  override func scrollWheel(with event: NSEvent) {
    if event.phase == .began || event.phase == .mayBegin || (event.phase.isEmpty && event.momentumPhase.isEmpty) {
      let y = event.scrollingDeltaY
      passing = (y > 0 && atTop) || (y < 0 && atEnd)
    }
    if passing { nextResponder?.scrollWheel(with: event) } else { super.scrollWheel(with: event) }
  }
}
struct LiveEmailWeb: NSViewRepresentable {
  var path: String
  func makeCoordinator() -> LiveEmailKeeper { LiveEmailKeeper() }
  func makeNSView(context: Context) -> WKWebView {
    let v = EmailWebView(frame: .zero, configuration: context.coordinator.config())
    context.coordinator.make(v, path)
    return v
  }
  func updateNSView(_ v: WKWebView, context: Context) {}
}
#else
struct LiveEmailWeb: UIViewRepresentable {
  var path: String
  func makeCoordinator() -> LiveEmailKeeper { LiveEmailKeeper() }
  func makeUIView(context: Context) -> WKWebView {
    let v = WKWebView(frame: .zero, configuration: context.coordinator.config())
    v.scrollView.contentInsetAdjustmentBehavior = .never
    // a bounce of its own at the top or the end would keep the finger from the conversation
    v.scrollView.bounces = false
    context.coordinator.make(v, path)
    return v
  }
  func updateUIView(_ v: WKWebView, context: Context) {}
}
#endif
