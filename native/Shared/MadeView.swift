import SwiftUI
import WebKit

/// An output the assistant made, in the conversation where it was made, as on the site (lib/views/outputs.mjs
/// preview): on paper, its title opening the whole output beside the conversation; a chart drawn from the server's own
/// SVG, the first rows of a table, or the start of a document or page.
struct MadeView: View {
  var made: Made
  var open: (WebRef) -> Void
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var narrow: Bool { sizeClass == .compact }
  #else
  var narrow: Bool { false }
  #endif

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      Button { open(WebRef(path: made.path, title: made.title)) } label: {
        Text(made.title).font(WFont.sans(Size.heading, .semibold)).foregroundStyle(Look.paperInk)
          .multilineTextAlignment(.leading).fixedSize(horizontal: false, vertical: true)
      }
      .buttonStyle(.plain)
      switch made.kind {
      case "chart":
        if let svg = (narrow ? made.svgNarrow : nil) ?? made.svg {
          ChartSVG(svg: svg)
        }
        if let note = made.note, !note.isEmpty {
          Text(note).font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft).fixedSize(horizontal: false, vertical: true)
        }
      case "table":
        let rows = made.rows ?? [], cols = made.columns ?? []
        TableBlock(header: cols, right: cols.indices.map { k in !rows.isEmpty && rows.allSatisfy { $0.indices.contains(k) && ($0[k].isEmpty || Double($0[k]) != nil) } },
                   rows: rows, size: Size.small, paper: true)
        if let more = made.more, more > 0 {
          Text(more == 1 ? "1 more row" : "\(more) more rows").font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft)
        }
      default:
        MarkdownView(text: made.text ?? "", size: Size.body, paper: true)
      }
    }
    .padding(.vertical, 20).padding(.horizontal, 24)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Look.paper, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Look.paperRule, lineWidth: 1))
    .environment(\.look, .light)
  }
}

/// the server's chart SVG, drawn by WebKit at the width it is given and the height its viewBox asks for
struct ChartSVG: View {
  var svg: String
  var ratio: CGFloat {
    guard let r = svg.range(of: #"viewBox="([\d.\s-]+)""#, options: .regularExpression) else { return 2 }
    let n = svg[r].split(whereSeparator: { !"0123456789.-".contains($0) }).compactMap { Double($0) }
    return n.count == 4 && n[3] > 0 ? CGFloat(n[2] / n[3]) : 2
  }
  var body: some View {
    #if os(macOS)
    // the Mac reads SVG itself (a vector image, sharp at any size); WebKit only if it ever cannot
    if let image = NSImage(data: Data(svg.utf8)) {
      Image(nsImage: image).resizable().aspectRatio(ratio, contentMode: .fit).frame(maxWidth: .infinity)
    } else { web }
    #else
    web
    #endif
  }
  var web: some View {
    SVGWeb(html: "<!doctype html><meta name=viewport content='width=device-width'><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block;width:100%;height:auto}</style>\(svg)")
      .aspectRatio(ratio, contentMode: .fit)
      .frame(maxWidth: .infinity)
  }
}

#if os(macOS)
private final class StillWebView: WKWebView {
  // the conversation scrolls, not the chart
  override func scrollWheel(with event: NSEvent) { nextResponder?.scrollWheel(with: event) }
}
struct SVGWeb: NSViewRepresentable {
  var html: String
  func makeNSView(context: Context) -> WKWebView {
    let w = StillWebView(frame: .zero, configuration: WKWebViewConfiguration())
    w.setValue(false, forKey: "drawsBackground")
    w.loadHTMLString(html, baseURL: nil)
    return w
  }
  func updateNSView(_ w: WKWebView, context: Context) {}
}
#else
struct SVGWeb: UIViewRepresentable {
  var html: String
  func makeUIView(context: Context) -> WKWebView {
    let w = WKWebView(frame: .zero, configuration: WKWebViewConfiguration())
    w.isOpaque = false; w.backgroundColor = .clear
    w.scrollView.isScrollEnabled = false; w.scrollView.backgroundColor = .clear
    w.loadHTMLString(html, baseURL: nil)
    return w
  }
  func updateUIView(_ w: WKWebView, context: Context) {}
}
#endif
