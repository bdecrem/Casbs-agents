import SwiftUI
import WebKit

/// An output the assistant made, in the conversation where it was made, as on the site (lib/views/outputs.mjs
/// preview): on paper, its title opening the whole output beside the conversation; a chart drawn from the server's own
/// SVG, the first rows of a table, or the start of a document or page.
struct MadeView: View {
  var made: Made
  var open: (WebRef) -> Void
  var body: some View {
    MadeBody(made: made, open: open)
    .padding(.vertical, 20).padding(.horizontal, 24)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Look.paper, in: RoundedRectangle(cornerRadius: 12))
    .overlay(RoundedRectangle(cornerRadius: 12).stroke(Look.paperRule, lineWidth: 1))
    .environment(\.look, .light)
  }
}

/// its title and what it holds, without the card: also for an output placed in a document
struct MadeBody: View {
  var made: Made
  var titled = false
  var open: (WebRef) -> Void
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var narrow: Bool { sizeClass == .compact }
  #else
  var narrow: Bool { false }
  #endif

  var body: some View {
    VStack(alignment: .leading, spacing: 12) {
      // in a document its name is a line of the text, not a heading over a card
      Button { open(WebRef(path: made.path, title: made.title)) } label: {
        Text(made.title).font(WFont.sans(titled ? Size.small : Size.heading, .semibold)).foregroundStyle(Look.paperInk)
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
      case "table" where made.comparison != nil:
        ComparisonView(c: made.comparison!, narrow: narrow)
      case "table":
        let rows = made.rows ?? [], cols = made.columns ?? []
        TableBlock(header: cols, right: cols.indices.map { k in !rows.isEmpty && rows.allSatisfy { $0.indices.contains(k) && ($0[k].isEmpty || Double($0[k]) != nil) } },
                   rows: rows, size: Size.small, paper: true)
        if let more = made.more, more > 0 {
          Text(more == 1 ? "1 more row" : "\(more) more rows").font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft)
        }
      case "workbook":
        MarkdownView(text: made.text ?? "", size: Size.body, paper: true)
        if let at = made.download { DownloadLink(path: at, label: "Download as Excel") }
      default:
        DocumentStart(parts: made.parts ?? [Made.Part(text: made.text ?? "")], open: { open(WebRef(path: made.path, title: made.title)) }, openPart: open)
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }
}

/// a file of the site's, saved from the conversation; what went wrong stands in the link's place
struct DownloadLink: View {
  var path: String
  var label: String
  @State private var busy = false
  @State private var problem: String?
  var body: some View {
    HStack(spacing: 8) {
      Button { get() } label: { Text(label).underline() }.buttonStyle(.plain).foregroundStyle(Look.paperAccent).disabled(busy)
      if busy { ProgressView().controlSize(.small) }
    }
    .font(WFont.sans(Size.small))
    if let problem { Text(problem).font(WFont.sans(Size.small)).foregroundStyle(Look.light.error).fixedSize(horizontal: false, vertical: true) }
  }
  func get() {
    busy = true; problem = nil
    Task {
      do { SavedFile.show(try await WorkshopAPI.shared.download(path)) } catch { problem = error.localizedDescription }
      busy = false
    }
  }
}

/// The start of a document or page, with the charts and tables placed in it: the first 280 points, fading out at the
/// bottom when there is more (site.css .made-doc). A tap anywhere on it opens the whole document.
struct DocumentStart: View {
  var parts: [Made.Part]
  var open: () -> Void
  var openPart: (WebRef) -> Void
  @State private var height: CGFloat = 0
  static let most: CGFloat = 280
  var cut: Bool { height > Self.most }
  var body: some View {
    VStack(alignment: .leading, spacing: 16) {
      ForEach(Array(parts.enumerated()), id: \.offset) { _, p in
        if let t = p.text { MarkdownView(text: t, size: Size.body, paper: true) }
        if let m = p.made { MadeBody(made: m, titled: true, open: openPart) }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    // its own full height, cut below: offered 280, a chart in it would be squeezed to nothing
    .fixedSize(horizontal: false, vertical: true)
    .background(GeometryReader { g in Color.clear.onAppear { height = g.size.height }.onChange(of: g.size.height) { height = g.size.height } })
    .frame(maxHeight: Self.most, alignment: .top)
    .clipped()
    .mask { LinearGradient(stops: [.init(color: .black, location: cut ? 0.7 : 1), .init(color: cut ? .clear : .black, location: 1)], startPoint: .top, endPoint: .bottom) }
    .padding(.bottom, cut ? -20 : 0)
    .contentShape(Rectangle())
    .onTapGesture(perform: open)
  }
}

/// A comparison of machine and human codes (lib/coding/view.mjs comparisonHtml): the counts, the rule, then a row per
/// point under its document, tinted by what happened and saying it in words; on a phone, or in a narrow column, a block
/// per point.
struct ComparisonView: View {
  var c: Made.Comparison
  var narrow: Bool
  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(c.line).font(WFont.sans(Size.heading)).foregroundStyle(Look.paperInk)
      Text(c.rule).font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft).padding(.bottom, 4)
      if narrow { blocks } else {
        ViewThatFits(in: .horizontal) {
          table.frame(minWidth: 480, idealWidth: 480, maxWidth: .infinity)
          blocks
        }
      }
      if !c.more.isEmpty { Text(c.more).font(WFont.sans(Size.small)).foregroundStyle(Look.paperSoft) }
    }
    .fixedSize(horizontal: false, vertical: true)
  }

  var docs: [(String, [Made.Comparison.Point])] {
    var out: [(String, [Made.Comparison.Point])] = []
    for p in c.points { if out.last?.0 == p.doc { out[out.count - 1].1.append(p) } else { out.append((p.doc, [p])) } }
    return out
  }
  func tint(_ kind: String) -> Color {
    switch kind {
    case "agree": return Color(hex: 0x3f8f5a).opacity(0.18)
    case "differ": return Color(hex: 0xb3261e).opacity(0.2)
    case "to_read": return Color(hex: 0xf4d35e).opacity(0.18)
    default: return Look.paperSoft.opacity(0.1)
    }
  }
  func code(_ s: String) -> Text { Text(s.isEmpty ? "none" : s).foregroundColor(s.isEmpty ? Look.paperSoft : Look.paperInk) }

  func line(_ q: Text, _ h: Text, _ m: Text, _ w: Text) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 12) {
      q.frame(maxWidth: .infinity, alignment: .leading)
      h.frame(width: 92, alignment: .leading)
      m.frame(width: 92, alignment: .leading)
      w.frame(width: 104, alignment: .leading)
    }
    .padding(.horizontal, 8)
  }
  var table: some View {
    VStack(alignment: .leading, spacing: 0) {
      line(Text("Question"), Text("Human code"), Text("Machine code"), Text("What happened"))
        .font(WFont.sans(Size.tiny, .semibold)).foregroundStyle(Look.paperSoft).padding(.bottom, 6)
      Rectangle().fill(Look.paperSoft).frame(height: 1)
      ForEach(Array(docs.enumerated()), id: \.offset) { _, d in
        Text(d.0).font(WFont.sans(Size.small, .semibold)).foregroundStyle(Look.paperInk).padding(.horizontal, 8).padding(.top, 14).padding(.bottom, 6)
        ForEach(Array(d.1.enumerated()), id: \.offset) { _, p in
          line(Text(p.question).foregroundColor(Look.paperInk), code(p.human), code(p.machine), Text(p.word).foregroundColor(Look.paperInk))
            .font(WFont.sans(Size.small)).padding(.vertical, 7).background(tint(p.kind))
          Rectangle().fill(Look.paperRule).frame(height: 1)
        }
      }
    }
  }
  var blocks: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(docs.enumerated()), id: \.offset) { _, d in
        Text(d.0).font(WFont.sans(Size.small, .semibold)).foregroundStyle(Look.paperInk).padding(.top, 14).padding(.bottom, 6)
        ForEach(Array(d.1.enumerated()), id: \.offset) { _, p in
          VStack(alignment: .leading, spacing: 3) {
            Text(p.question).font(WFont.sans(Size.small, .medium)).foregroundStyle(Look.paperInk)
            Text("Human code: ").foregroundColor(Look.paperSoft) + code(p.human)
            Text("Machine code: ").foregroundColor(Look.paperSoft) + code(p.machine)
            Text(p.word).foregroundStyle(Look.paperInk)
          }
          .font(WFont.sans(15)).padding(.horizontal, 8).padding(.vertical, 10)
          .frame(maxWidth: .infinity, alignment: .leading).background(tint(p.kind))
          Rectangle().fill(Look.paperRule).frame(height: 1)
        }
      }
    }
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
