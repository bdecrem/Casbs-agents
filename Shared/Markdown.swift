import SwiftUI

/// Markdown as the assistant writes it, from Ola's apps (apps/activist-ai/apple/Shared/Markdown.swift): paragraphs,
/// headings, lists, quotes, tables and code blocks. Inline styling is Foundation's Markdown parser; the blocks are
/// parsed here, forgivingly, since half-written text streams in while the assistant answers.
enum MDBlock: Hashable {
  case paragraph(String)
  case heading(Int, String)
  case bullets([String])
  case numbered(Int, [String])
  case quote(String)
  case code(String, String)
  case table([String], [Bool], [[String]])
  case rule
}

enum MarkdownParser {
  static func blocks(_ text: String) -> [MDBlock] {
    let lines = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
    var out: [MDBlock] = []
    var para: [String] = []
    var i = 0
    func flush() {
      if !para.isEmpty { out.append(.paragraph(para.joined(separator: "\n"))) }
      para = []
    }
    func trimmed(_ s: String) -> String { s.trimmingCharacters(in: .whitespaces) }
    func isBullet(_ s: String) -> Bool { let t = trimmed(s); return t.hasPrefix("- ") || t.hasPrefix("* ") || t.hasPrefix("+ ") }
    func numberedItem(_ s: String) -> (Int, String)? {
      let t = trimmed(s)
      guard let dot = t.firstIndex(where: { $0 == "." || $0 == ")" }), let n = Int(t[..<dot]), t.index(after: dot) < t.endIndex, t[t.index(after: dot)] == " " else { return nil }
      return (n, String(t[t.index(dot, offsetBy: 2)...]))
    }
    func cells(_ s: String) -> [String] {
      var t = trimmed(s)
      if t.hasPrefix("|") { t.removeFirst() }
      if t.hasSuffix("|") { t.removeLast() }
      return t.components(separatedBy: "|").map(trimmed)
    }
    func isDivider(_ s: String) -> Bool {
      let t = trimmed(s)
      return t.contains("-") && t.allSatisfy { "|:- ".contains($0) }
    }
    while i < lines.count {
      let line = lines[i]
      let t = trimmed(line)
      if t.isEmpty { flush(); i += 1; continue }
      if t.hasPrefix("```") {
        flush()
        let lang = String(t.dropFirst(3)).trimmingCharacters(in: .whitespaces)
        var code: [String] = []
        i += 1
        while i < lines.count, !trimmed(lines[i]).hasPrefix("```") { code.append(lines[i]); i += 1 }
        i += 1
        out.append(.code(lang, code.joined(separator: "\n")))
        continue
      }
      if t.hasPrefix("#") {
        let level = t.prefix(while: { $0 == "#" }).count
        if level <= 6, t.dropFirst(level).first == " " {
          flush(); out.append(.heading(level, String(t.dropFirst(level + 1)))); i += 1; continue
        }
      }
      if t == "---" || t == "***" || t == "___" { flush(); out.append(.rule); i += 1; continue }
      if t.hasPrefix(">") {
        flush()
        var q: [String] = []
        while i < lines.count, trimmed(lines[i]).hasPrefix(">") { q.append(String(trimmed(lines[i]).dropFirst()).trimmingCharacters(in: .whitespaces)); i += 1 }
        out.append(.quote(q.joined(separator: " ")))
        continue
      }
      if t.contains("|"), i + 1 < lines.count, isDivider(lines[i + 1]) {
        flush()
        let header = cells(line)
        let right = cells(lines[i + 1]).map { $0.hasSuffix(":") && !$0.hasPrefix(":") }
        i += 2
        var rows: [[String]] = []
        while i < lines.count, trimmed(lines[i]).contains("|") { rows.append(cells(lines[i])); i += 1 }
        out.append(.table(header, right, rows))
        continue
      }
      if isBullet(line) {
        flush()
        var items: [String] = []
        while i < lines.count {
          if isBullet(lines[i]) { items.append(String(trimmed(lines[i]).dropFirst(2))) }
          else if !trimmed(lines[i]).isEmpty, lines[i].hasPrefix("  "), !items.isEmpty { items[items.count - 1] += " " + trimmed(lines[i]) }
          else { break }
          i += 1
        }
        out.append(.bullets(items))
        continue
      }
      if let first = numberedItem(line) {
        flush()
        var items: [String] = []
        while i < lines.count {
          if let it = numberedItem(lines[i]) { items.append(it.1) }
          else if !trimmed(lines[i]).isEmpty, lines[i].hasPrefix("  "), !items.isEmpty { items[items.count - 1] += " " + trimmed(lines[i]) }
          else { break }
          i += 1
        }
        out.append(.numbered(first.0, items))
        continue
      }
      para.append(t)
      i += 1
    }
    flush()
    return out
  }

  /// inline Markdown (bold, italic, code, links) as styled text
  static func inline(_ s: String, size: CGFloat, serif: Bool, link: Color) -> AttributedString {
    var a = (try? AttributedString(markdown: s, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace))) ?? AttributedString(s)
    for run in a.runs {
      guard let intent = run.inlinePresentationIntent else { continue }
      if intent.contains(.code) {
        a[run.range].font = .system(size: size * 0.86, design: .monospaced)
      } else if intent.contains(.stronglyEmphasized) {
        a[run.range].font = serif ? WFont.serif(size, .semibold) : WFont.sans(size, .semibold)
      } else if intent.contains(.emphasized) {
        a[run.range].font = serif ? WFont.serif(size, italic: true) : WFont.sans(size).italic()
      }
    }
    for run in a.runs where run.link != nil {
      a[run.range].foregroundColor = link
      a[run.range].underlineStyle = .single
    }
    return a
  }
}

/// Markdown in the conversation (Instrument Sans on the look) or on paper (Source Serif 4, light in every look).
struct MarkdownView: View {
  var text: String
  var size: CGFloat = Size.body
  var paper = false
  /// the plan's steps, by their text (normalized, see `PlanMarks.key`), and their state: done, here or todo
  var marks: [String: String] = [:]
  @Environment(\.look) var look

  var ink: Color { paper ? Look.paperInk : look.ink }
  var soft: Color { paper ? Look.paperSoft : look.soft }
  var rule: Color { paper ? Look.paperRule : look.rule }
  func font(_ s: CGFloat, _ w: WFont.W = .regular) -> Font { paper ? WFont.serif(s, w) : WFont.sans(s, w) }
  func inline(_ s: String, _ sz: CGFloat? = nil) -> AttributedString {
    MarkdownParser.inline(s, size: sz ?? size, serif: paper, link: paper ? Color(hex: 0x9a4a17) : look.accent)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: size * 0.7) {
      ForEach(Array(MarkdownParser.blocks(text).enumerated()), id: \.offset) { _, b in block(b) }
    }
    .textSelection(.enabled)
  }

  @ViewBuilder func block(_ b: MDBlock) -> some View {
    switch b {
    case .paragraph(let s):
      marked(s) { Text(inline(s)).font(font(size)).lineSpacing(size * 0.3).foregroundStyle(mark(s) == "done" ? soft : ink).fixedSize(horizontal: false, vertical: true) }
    case .heading(let level, let s):
      marked(s) { Text(inline(s, level <= 2 ? size * 1.2 : size)).font(WFont.sans(level <= 2 ? size * 1.2 : size, .semibold)).foregroundStyle(mark(s) == "done" ? soft : ink).padding(.top, 4) }
    case .bullets(let items) where items.contains { mark($0) != nil }:
      steps(items)
    case .numbered(_, let items) where items.contains { mark($0) != nil }:
      steps(items)
    case .bullets(let items):
      VStack(alignment: .leading, spacing: size * 0.3) {
        ForEach(Array(items.enumerated()), id: \.offset) { _, it in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\u{2022}").font(font(size)).foregroundStyle(soft)
            Text(inline(it)).font(font(size)).lineSpacing(size * 0.3).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
          }
        }
      }
    case .numbered(let start, let items):
      VStack(alignment: .leading, spacing: size * 0.3) {
        ForEach(Array(items.enumerated()), id: \.offset) { n, it in
          HStack(alignment: .firstTextBaseline, spacing: 8) {
            Text("\(start + n).").font(WFont.sans(size, .medium)).foregroundStyle(soft).monospacedDigit().frame(minWidth: 18, alignment: .trailing)
            Text(inline(it)).font(font(size)).lineSpacing(size * 0.3).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
          }
        }
      }
    case .quote(let s):
      Text(inline(s)).font(paper ? WFont.serif(size, italic: true) : WFont.sans(size).italic()).lineSpacing(size * 0.3).foregroundStyle(soft).padding(.leading, 14)
        .overlay(alignment: .leading) { Rectangle().fill(rule).frame(width: 2) }
    case .code(_, let code):
      ScrollView(.horizontal, showsIndicators: false) {
        Text(code).font(.system(size: size * 0.82, design: .monospaced)).foregroundStyle(ink).fixedSize().textSelection(.enabled).padding(12)
      }
      .background(paper ? Color.black.opacity(0.045) : look.raise, in: RoundedRectangle(cornerRadius: 6))
    case .table(let header, let right, let rows):
      TableBlock(header: header, right: right, rows: rows, size: size, paper: paper)
    case .rule:
      Rectangle().fill(rule).frame(height: 1)
    }
  }

  // ---- the plan's step marks (site.css .plan .step): the line moves over 28 for its mark; "Now" on the right
  func mark(_ s: String) -> String? { marks.isEmpty ? nil : marks[PlanMarks.key(s)] }

  @ViewBuilder func marked<C: View>(_ s: String, @ViewBuilder _ c: () -> C) -> some View {
    if let m = mark(s) {
      HStack(alignment: .top, spacing: 12) {
        StepMark(state: m).padding(.top, 2)
        c().frame(maxWidth: .infinity, alignment: .leading)
        if m == "here" { Text("Now").font(WFont.sans(12, .semibold)).foregroundStyle(look.accent).padding(.top, 2) }
      }
    } else { c() }
  }

  /// a list whose items are steps: each item with its mark in place of its number or bullet, 12 apart
  func steps(_ items: [String]) -> some View {
    VStack(alignment: .leading, spacing: 12) {
      ForEach(Array(items.enumerated()), id: \.offset) { _, it in
        marked(it) { Text(inline(it)).font(font(size)).lineSpacing(size * 0.3).foregroundStyle(mark(it) == "done" ? soft : ink).fixedSize(horizontal: false, vertical: true) }
      }
    }
  }
}

/// matching the server's plan blocks (lib/research/markdown.mjs planBlocks) to the blocks drawn here, by their words
enum PlanMarks {
  static func key(_ s: String) -> String {
    var t = s.lowercased().filter { !"*_`#".contains($0) }
    t = t.replacingOccurrences(of: #"^\s*([-+•]|\d+[.)])\s+"#, with: "", options: .regularExpression)
    return t.split(whereSeparator: \.isWhitespace).joined(separator: " ")
  }
  static func of(_ steps: [ProjectInfo.PlanStep]?) -> [String: String] {
    var out: [String: String] = [:]
    for s in steps ?? [] { out[key(s.text)] = s.state }
    return out
  }
}

/// A table. On a phone a wide table becomes a block per row, as on the site (`table.stack`): nothing slides sideways.
struct TableBlock: View {
  var header: [String]
  var right: [Bool]
  var rows: [[String]]
  var size: CGFloat
  var paper: Bool
  @Environment(\.look) var look
  #if os(iOS)
  @Environment(\.horizontalSizeClass) var sizeClass
  var compact: Bool { sizeClass == .compact }
  #else
  var compact: Bool { false }
  #endif

  var ink: Color { paper ? Look.paperInk : look.ink }
  var soft: Color { paper ? Look.paperSoft : look.soft }
  var rule: Color { paper ? Look.paperRule : look.rule }
  func inline(_ s: String) -> AttributedString { MarkdownParser.inline(s, size: Size.small, serif: false, link: look.accent) }

  var body: some View {
    if compact && header.count > 2 { stacked } else { grid }
  }

  var grid: some View {
    Grid(alignment: .leading, horizontalSpacing: 18, verticalSpacing: 0) {
      GridRow { ForEach(header.indices, id: \.self) { c in cell(header[c], c, head: true) } }.padding(.bottom, 6)
      Rectangle().fill(soft).frame(height: 1).gridCellUnsizedAxes(.horizontal)
      ForEach(rows.indices, id: \.self) { r in
        GridRow { ForEach(header.indices, id: \.self) { c in cell(c < rows[r].count ? rows[r][c] : "", c, head: false) } }.padding(.vertical, 6)
        Rectangle().fill(rule).frame(height: 1).gridCellUnsizedAxes(.horizontal)
      }
    }
  }

  var stacked: some View {
    VStack(alignment: .leading, spacing: 0) {
      ForEach(rows.indices, id: \.self) { r in
        VStack(alignment: .leading, spacing: 4) {
          ForEach(header.indices, id: \.self) { c in
            HStack(alignment: .firstTextBaseline, spacing: 10) {
              Text(header[c]).font(WFont.sans(Size.tiny, .medium)).foregroundStyle(soft).frame(width: 96, alignment: .leading)
              Text(inline(c < rows[r].count ? rows[r][c] : "")).font(WFont.sans(Size.small)).foregroundStyle(ink).fixedSize(horizontal: false, vertical: true)
            }
          }
        }
        .padding(.vertical, 10)
        Rectangle().fill(rule).frame(height: 1)
      }
    }
  }

  func cell(_ s: String, _ c: Int, head: Bool) -> some View {
    Text(inline(s))
      .font(head ? WFont.sans(Size.tiny, .semibold) : WFont.sans(Size.small))
      .foregroundStyle(head ? soft : ink)
      .monospacedDigit()
      .gridColumnAlignment(c < right.count && right[c] ? .trailing : .leading)
  }
}
