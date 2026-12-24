import SwiftUI
import WebKit

/// The site's own pages inside the app (the library, outputs, the Lab Notebook, settings, a Reporter edition, the
/// Reviewer's paper, the account): signed in with the app's session, and drawn without the site's sidebar, since the
/// app has its own (the server leaves it out for the word TheWorkshopApp in the user agent, lib/look.mjs isApp).
enum WebStore {
  @MainActor static var store: WKWebsiteDataStore { .default() }

  /// the app's session cookies, copied into the web views' cookie store before a page opens
  @MainActor static func sync() async {
    let jar = store.httpCookieStore
    for c in WorkshopAPI.shared.cookies() { await jar.setCookie(c) }
  }
  /// the web views' cookies, copied back (a sign-up or sign-in done on a page)
  @MainActor static func pull() async {
    let all = await store.httpCookieStore.allCookies()
    let host = WorkshopAPI.shared.base.host ?? ""
    for c in all where c.domain.hasSuffix(host) || host.hasSuffix(c.domain.trimmingCharacters(in: CharacterSet(charactersIn: "."))) {
      HTTPCookieStorage.shared.setCookie(c)
    }
  }
  @MainActor static func forget() async {
    let all = await store.httpCookieStore.allCookies()
    for c in all { await store.httpCookieStore.deleteCookie(c) }
  }
}

@MainActor
final class WebCoordinator: NSObject, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate {
  var onPath: ((String) -> Void)?
  var onTitle: ((String) -> Void)?
  /// a form was sent on the page, and the page that answers it is there
  var onSent: (() -> Void)?
  private var sending = false
  var downloads: [WKDownload: URL] = [:]
  private var asked: URL?

  /// loads what the app asks for, once: a link followed on the page is not undone when the app draws itself again, and a
  /// page that is there already (a project's settings, after its address changed) is not loaded a second time
  func show(_ url: URL, in v: WKWebView) {
    guard asked != url else { return }
    asked = url
    if v.url?.path != url.path { v.load(URLRequest(url: url)) }
  }

  func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction) async -> WKNavigationActionPolicy {
    guard let url = action.request.url else { return .cancel }
    // another site opens in the browser; the Workshop's own pages stay here
    if let host = url.host, host != WorkshopAPI.shared.base.host, ["http", "https"].contains(url.scheme ?? "") {
      if action.navigationType == .linkActivated || action.targetFrame == nil { openOutside(url); return .cancel }
    }
    if action.shouldPerformDownload { return .download }
    if action.targetFrame?.isMainFrame != false {
      // a Builder project's own website is a site of its own, for the browser
      if url.path.hasPrefix("/site/") { openOutside(url); return .cancel }
      if action.request.httpMethod == "POST" { sending = true }
    }
    return .allow
  }

  func webView(_ webView: WKWebView, decidePolicyFor response: WKNavigationResponse) async -> WKNavigationResponsePolicy {
    // a CSV, a .bib, a document's file: kept as a file, not shown as a page
    if let h = response.response as? HTTPURLResponse, let d = h.value(forHTTPHeaderField: "Content-Disposition"), d.contains("attachment") { return .download }
    return response.canShowMIMEType ? .allow : .download
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    if let p = webView.url?.path { onPath?(p) }
    if let t = webView.title, !t.isEmpty { onTitle?(t.components(separatedBy: " · ").first ?? t) }
    if sending { sending = false; onSent?() }
  }

  // a link that asks for a new window (target=_blank) on this site: open it here
  func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
    if let url = action.request.url {
      if url.host == WorkshopAPI.shared.base.host { webView.load(action.request) } else { openOutside(url) }
    }
    return nil
  }

  func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) { download.delegate = self }
  func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) { download.delegate = self }

  func download(_ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String) async -> URL? {
    let url = SavedFile.place(suggestedFilename)
    downloads[download] = url
    return url
  }

  func downloadDidFinish(_ download: WKDownload) {
    if let url = downloads.removeValue(forKey: download) { SavedFile.show(url) }
  }

  func openOutside(_ url: URL) {
    #if os(macOS)
    NSWorkspace.shared.open(url)
    #else
    UIApplication.shared.open(url)
    #endif
  }
}

/// A file from the site: on a Mac it is saved to Downloads and shown in the Finder; on a phone the system asks where it goes.
enum SavedFile {
  static func place(_ name: String) -> URL {
    #if os(macOS)
    let dir = FileManager.default.urls(for: .downloadsDirectory, in: .userDomainMask).first ?? FileManager.default.temporaryDirectory
    #else
    let dir = FileManager.default.temporaryDirectory
    #endif
    let ext = (name as NSString).pathExtension, stem = (name as NSString).deletingPathExtension
    var url = dir.appendingPathComponent(name)
    var n = 2
    while FileManager.default.fileExists(atPath: url.path) {
      url = dir.appendingPathComponent(ext.isEmpty ? "\(stem) \(n)" : "\(stem) \(n).\(ext)"); n += 1
    }
    return url
  }

  #if os(macOS)
  /// the last file saved, for the check that draws off screen (Mac/Snapshot.swift), which opens no Finder window
  @MainActor static var saved: URL?
  #endif

  @MainActor static func show(_ url: URL) {
    #if os(macOS)
    saved = url
    if Snapshot.outputDirectory != nil { return }
    NSWorkspace.shared.activateFileViewerSelecting([url])
    #else
    let vc = UIActivityViewController(activityItems: [url], applicationActivities: nil)
    let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
    var top = scene?.windows.first { $0.isKeyWindow }?.rootViewController
    while let p = top?.presentedViewController { top = p }
    vc.popoverPresentationController?.sourceView = top?.view
    top?.present(vc, animated: true)
    #endif
  }
}

/// one of the site's pages. After a form sent on it the app asks the site again who this is and what they have.
struct WebPage: View {
  var path: String
  var onPath: ((String) -> Void)? = nil
  var onTitle: ((String) -> Void)? = nil
  var onSent: (() async -> Void)? = nil
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @State private var ready = false

  var body: some View {
    ZStack {
      look.background
      if ready { WebViewRep(url: WorkshopAPI.shared.url(path), look: look, onPath: onPath, onTitle: onTitle, onSent: { Task { await app.pageSent(); await onSent?() } }) }
    }
    .task(id: path) { await WebStore.sync(); ready = true }
  }
}

#if os(macOS)
struct WebViewRep: NSViewRepresentable {
  var url: URL
  var look: Look
  var onPath: ((String) -> Void)?
  var onTitle: ((String) -> Void)?
  var onSent: (() -> Void)?
  func makeCoordinator() -> WebCoordinator { WebCoordinator() }
  func makeNSView(context: Context) -> WKWebView {
    let v = WKWebView(frame: .zero, configuration: webConfig())
    v.navigationDelegate = context.coordinator
    v.uiDelegate = context.coordinator
    v.setValue(false, forKey: "drawsBackground")
    context.coordinator.show(url, in: v)
    return v
  }
  func updateNSView(_ v: WKWebView, context: Context) {
    context.coordinator.onPath = onPath; context.coordinator.onTitle = onTitle; context.coordinator.onSent = onSent
    context.coordinator.show(url, in: v)
  }
}
#else
struct WebViewRep: UIViewRepresentable {
  var url: URL
  var look: Look
  var onPath: ((String) -> Void)?
  var onTitle: ((String) -> Void)?
  var onSent: (() -> Void)?
  func makeCoordinator() -> WebCoordinator { WebCoordinator() }
  func makeUIView(context: Context) -> WKWebView {
    let v = WKWebView(frame: .zero, configuration: webConfig())
    v.navigationDelegate = context.coordinator
    v.uiDelegate = context.coordinator
    v.isOpaque = false
    v.backgroundColor = .clear
    v.scrollView.backgroundColor = .clear
    v.allowsBackForwardNavigationGestures = true
    context.coordinator.show(url, in: v)
    return v
  }
  func updateUIView(_ v: WKWebView, context: Context) {
    context.coordinator.onPath = onPath; context.coordinator.onTitle = onTitle; context.coordinator.onSent = onSent
    context.coordinator.show(url, in: v)
  }
}
#endif

@MainActor func webConfig() -> WKWebViewConfiguration {
  let c = WKWebViewConfiguration()
  c.websiteDataStore = WebStore.store
  c.applicationNameForUserAgent = WorkshopAPI.appWord
  return c
}
