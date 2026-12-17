import SwiftUI

/// A look may bring its own drawings for the types of project (Bart, Dec 17: a theme covers the colours and the
/// icons, the icons only in that theme). The drawings are the site's own (LOOK_ICONS in the Workshop's
/// lib/views.mjs): the d of an SVG path in a 16 × 16 box, one for the line and one for the stroke in the look's
/// accent. A look without a set keeps the SF Symbols of typeSymbol().
struct LookIcon {
  var line: String
  var mark: String
}

enum LookIcons {
  /// by the look's key, then by the type of project; a new look's set goes here
  static let sets: [String: [String: LookIcon]] = [
    Look.blueprint.key: Look.blueprintIcons,
  ]
}

/// the icon of a type of project, in the look that is on. `size` is the point size the SF Symbol has in the looks
/// without their own drawings; a drawing fills a box a quarter larger, which is the room such a symbol takes.
struct TypeIcon: View {
  var type: String
  var size: CGFloat
  @Environment(\.look) var look
  var body: some View {
    if let own = LookIcons.sets[look.key]?[type] {
      let box = (size * 1.25).rounded()
      let pen = StrokeStyle(lineWidth: max(1.1, box / 16 * 1.1), lineCap: .round, lineJoin: .round)
      ZStack {
        IconShape(d: own.line).stroke(style: pen)
        IconShape(d: own.mark).stroke(look.accent, style: pen)
      }
      .frame(width: box, height: box)
      .alignmentGuide(.firstTextBaseline) { d in d[.bottom] - box * 0.16 }
      .accessibilityHidden(true)
    } else {
      Image(systemName: typeSymbol(type)).font(.system(size: size))
    }
  }
}

/// An SVG path's d, drawn in the middle of the rectangle at the largest size that fits its 16 × 16 box.
/// It reads M L H V C Q Z, large or small; no arcs (a drawing for a look is written without them).
struct IconShape: Shape {
  var d: String

  private enum Token { case command(Character), number(CGFloat) }

  private var tokens: [Token] {
    var out: [Token] = [], cur = ""
    func flush() {
      guard !cur.isEmpty else { return }
      let text = cur.hasPrefix("-.") ? "-0" + cur.dropFirst() : cur.hasPrefix(".") ? "0" + cur : cur
      if let v = Double(text) { out.append(.number(CGFloat(v))) }
      cur = ""
    }
    for ch in d {
      if ch.isLetter { flush(); out.append(.command(ch)) }
      else if ch == "-" { flush(); cur = "-" }
      else if ch == "." { if cur.contains(".") { flush() }; cur.append(ch) }
      else if ch.isNumber { cur.append(ch) }
      else { flush() }
    }
    flush()
    return out
  }

  func path(in rect: CGRect) -> Path {
    var p = Path()
    let s = min(rect.width, rect.height) / 16
    let ox = rect.midX - 8 * s, oy = rect.midY - 8 * s
    func at(_ q: CGPoint) -> CGPoint { CGPoint(x: ox + q.x * s, y: oy + q.y * s) }
    let t = tokens
    var i = 0, cmd: Character = "M", pt = CGPoint.zero, start = CGPoint.zero
    func num() -> CGFloat {
      defer { i += 1 }
      if i < t.count, case .number(let v) = t[i] { return v }
      return 0
    }
    func point(_ rel: Bool) -> CGPoint {
      let x = num(), y = num()
      return rel ? CGPoint(x: pt.x + x, y: pt.y + y) : CGPoint(x: x, y: y)
    }
    while i < t.count {
      if case .command(let c) = t[i] {
        cmd = c; i += 1
        if c == "z" || c == "Z" { p.closeSubpath(); pt = start; continue }
      }
      let rel = cmd.isLowercase
      switch cmd {
      case "M", "m":
        pt = point(rel); start = pt; p.move(to: at(pt)); cmd = rel ? "l" : "L"
      case "L", "l":
        pt = point(rel); p.addLine(to: at(pt))
      case "H", "h":
        let x = num(); pt.x = rel ? pt.x + x : x; p.addLine(to: at(pt))
      case "V", "v":
        let y = num(); pt.y = rel ? pt.y + y : y; p.addLine(to: at(pt))
      case "C", "c":
        let a = point(rel), b = point(rel), e = point(rel)
        p.addCurve(to: at(e), control1: at(a), control2: at(b)); pt = e
      case "Q", "q":
        let a = point(rel), e = point(rel)
        p.addQuadCurve(to: at(e), control: at(a)); pt = e
      default:
        i += 1
      }
    }
    return p
  }
}
