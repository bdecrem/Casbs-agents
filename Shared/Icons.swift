import SwiftUI

/// The site's own small drawings (lib/views.mjs TYPE_ICONS, UPDOWN, CHECK, PLUS; the conversation's PANEL_ICON, send and
/// attach), drawn from the same SVG paths with the same line widths, so the apps and casbs.ola.cx share one hand.
enum WIconKind: Hashable {
  case type(String), updown, check, plus, panel, send, attach, tick, back, more, search, help, close
}

struct WIcon: View {
  var kind: WIconKind
  var size: CGFloat = 16
  /// a line width other than the drawing's own (the site sets some per place, e.g. 1 on the projects page)
  var weight: CGFloat? = nil

  @Environment(\.look) var look

  var body: some View {
    Group {
      // a type of project in a look with its own drawings (LookIcons.swift): the line, and one stroke in the accent
      if case .type(let t) = kind, let own = LookIcons.sets[look.key]?[t] {
        ZStack {
          draw(Spec(box: 16, width: 1.1, paths: [own.line]))
          draw(Spec(box: 16, width: 1.1, paths: [own.mark])).foregroundStyle(look.accent)
        }
      } else if kind == .help {
        // the dot of the question mark is a touch heavier than the line (the site's 1.7 against 1.3)
        ZStack { draw(WIcon.spec(.help)); draw(Spec(box: 18, width: 1.7, paths: ["M9 12.75v.05"])) }
      } else { draw(WIcon.spec(kind)) }
    }
    .frame(width: size, height: size)
    .accessibilityHidden(true)
  }

  func draw(_ spec: Spec) -> some View {
    IconShape(spec: spec).stroke(style: StrokeStyle(lineWidth: (weight ?? spec.width) * size / spec.box, lineCap: .round, lineJoin: .round))
  }

  struct Spec { var box: CGFloat; var width: CGFloat; var paths: [String]; var circles: [(CGFloat, CGFloat, CGFloat)] = []; var rects: [(CGRect, CGFloat)] = [] }

  static func spec(_ k: WIconKind) -> Spec {
    switch k {
    case .type("researcher"): return Spec(box: 16, width: 1.1, paths: ["M8 4.4C6.8 3.5 5 3.1 2.2 3.2v8.9c2.8-.1 4.6.3 5.8 1.2 1.2-.9 3-1.3 5.8-1.2V3.2C11 3.1 9.2 3.5 8 4.4zM8 4.4v8.9"])
    case .type("reviewer"): return Spec(box: 16, width: 1.1, paths: ["M3.2 1.8h6.3l3.3 3.3v4.4M9.5 1.8v3.3h3.3M3.2 1.8v12.4h4.8M5.2 6.3h4.3M5.2 8.7h2.6", "m12.9 13.4 1.6 1.6"], circles: [(11.2, 11.7, 2.3)])
    case .type("factchecker"): return Spec(box: 16, width: 1.1, paths: ["m10.4 10.4 3.3 3.3M5 7.1l1.4 1.4 2.6-2.9"], circles: [(7, 7, 4.7)])
    case .type("reporter"): return Spec(box: 16, width: 1.1, paths: ["M2.3 3.2h9v8.3a1.4 1.4 0 0 0 1.4 1.4H3.7a1.4 1.4 0 0 1-1.4-1.4zM11.3 6h2.5v5.5a1.2 1.2 0 0 1-2.5 0M4.7 6.3h4.2M4.7 9h2.6"])
    // the parts and Builder (owners only), as the site's lib/icons.mjs has them
    case .type("fideaux"): return Spec(box: 16, width: 1.1, paths: ["M8 2.2v7.3M5.1 6.7 8 9.6l2.9-2.9M2.6 10.2v3.3h10.8v-3.3"])
    case .type("designer"): return Spec(box: 16, width: 1.1, paths: ["M2.5 13.5L3.4 10.2L10.8 2.8Q11.6 2 12.4 2.8L13.2 3.6Q14 4.4 13.2 5.2L5.8 12.6ZM9.6 4L12 6.4M3.4 10.2L5.8 12.6"])
    case .type("coding"): return Spec(box: 16, width: 1.1, paths: ["M2.4 2.4h5.3l5.9 5.9-5.3 5.3-5.9-5.9z"], circles: [(5.3, 5.3, 1)])
    case .type("validation"): return Spec(box: 16, width: 1.1, paths: ["M2.2 3h4.9v10H2.2zM8.9 3h4.9v10H8.9zM3.7 6.2h1.9M10.4 6.2h1.9M3.7 9h1.9M10.4 9h1.9"])
    case .type("builder"): return Spec(box: 16, width: 1.1, paths: ["m5 6.4 2 1.8-2 1.8M8.6 10.2h2.6"], rects: [(CGRect(x: 2.3, y: 3, width: 11.4, height: 10), 1.4)])
    case .type: return Spec(box: 16, width: 1.1, paths: ["M2.5 4.5h4l1.5 1.5h5.5v6.5h-11z"])
    case .updown: return Spec(box: 16, width: 1.5, paths: ["m5 6.2 3-3 3 3M5 9.8l3 3 3-3"])
    case .check: return Spec(box: 16, width: 1.5, paths: ["m3.5 8.4 3 3 6-6.4"])
    case .plus: return Spec(box: 16, width: 1.2, paths: ["M8 3.5v9M3.5 8h9"])
    case .panel: return Spec(box: 20, width: 1.6, paths: ["M12 3.75v12.5"], rects: [(CGRect(x: 2.75, y: 3.75, width: 14.5, height: 12.5), 2)])
    case .send: return Spec(box: 20, width: 2, paths: ["M10 16V4.5M4.75 9.5 10 4.25l5.25 5.25"])
    case .attach: return Spec(box: 20, width: 1.6, paths: ["M10 4v12M4 10h12"])
    case .tick: return Spec(box: 18, width: 2, paths: ["m4 9.5 3.4 3.4L14 6"])
    // the way back to the list of projects, the project's own menu, and searching the list: drawn in the same hand
    case .back: return Spec(box: 16, width: 1.5, paths: ["M10 3 5 8l5 5"])
    case .more: return Spec(box: 16, width: 1.6, paths: [], circles: [(3.2, 8, 0.45), (8, 8, 0.45), (12.8, 8, 0.45)])
    case .search: return Spec(box: 16, width: 1.3, paths: ["m10.4 10.4 3.3 3.3"], circles: [(7, 7, 4.7)])
    // "What is this?" and Close (Bart, Dec 18), the site's `help` and `close` in lib/icons.mjs: 18 points, a 1.3 line
    case .help: return Spec(box: 18, width: 1.3, paths: ["M6.9 7.1a2.15 2.15 0 1 1 3.3 1.8c-.75.5-1.2.9-1.2 1.75"], circles: [(9, 9, 7.35)])
    case .close: return Spec(box: 18, width: 1.3, paths: ["M5 5l8 8M13 5l-8 8"])
    }
  }
}

private struct IconShape: Shape {
  var spec: WIcon.Spec
  func path(in rect: CGRect) -> Path {
    var p = Path()
    for d in spec.paths { p.addPath(SVGPath.parse(d)) }
    for (x, y, r) in spec.circles { p.addEllipse(in: CGRect(x: x - r, y: y - r, width: 2 * r, height: 2 * r)) }
    for (r, rx) in spec.rects { p.addRoundedRect(in: r, cornerSize: CGSize(width: rx, height: rx)) }
    let s = min(rect.width, rect.height) / spec.box
    return p.applying(CGAffineTransform(scaleX: s, y: s).translatedBy(x: rect.minX / s, y: rect.minY / s))
  }
}

/// SVG path data (M L H V C S Q A Z, absolute and relative) as a Path
enum SVGPath {
  static func parse(_ d: String) -> Path {
    var tokens: [String] = []
    var i = d.startIndex
    while i < d.endIndex {
      let c = d[i]
      if c.isLetter { tokens.append(String(c)); i = d.index(after: i); continue }
      if c == "-" || c == "+" || c == "." || c.isNumber {
        var j = i, seenDot = false, seenExp = false
        if d[j] == "-" || d[j] == "+" { j = d.index(after: j) }
        while j < d.endIndex {
          let x = d[j]
          if x.isNumber { j = d.index(after: j) }
          else if x == "." && !seenDot && !seenExp { seenDot = true; j = d.index(after: j) }
          else if (x == "e" || x == "E") && !seenExp { seenExp = true; j = d.index(after: j); if j < d.endIndex, d[j] == "-" || d[j] == "+" { j = d.index(after: j) } }
          else { break }
        }
        tokens.append(String(d[i..<j])); i = j; continue
      }
      i = d.index(after: i)
    }
    var p = Path()
    var cur = CGPoint.zero, start = CGPoint.zero, lastCtrl: CGPoint? = nil
    var cmd: Character = "M"
    var k = 0
    func num() -> CGFloat { defer { k += 1 }; return k < tokens.count ? CGFloat(Double(tokens[k]) ?? 0) : 0 }
    func flag() -> Bool { num() != 0 }
    while k < tokens.count {
      if let ch = tokens[k].first, ch.isLetter { cmd = ch; k += 1; if cmd == "z" || cmd == "Z" { p.closeSubpath(); cur = start; lastCtrl = nil; continue } }
      else if cmd == "z" || cmd == "Z" { k += 1; continue }
      let rel = cmd.isLowercase
      let o = rel ? cur : .zero
      switch cmd.uppercased().first! {
      case "M":
        cur = CGPoint(x: o.x + num(), y: o.y + num()); p.move(to: cur); start = cur
        cmd = rel ? "l" : "L"; lastCtrl = nil
      case "L": cur = CGPoint(x: o.x + num(), y: o.y + num()); p.addLine(to: cur); lastCtrl = nil
      case "H": cur = CGPoint(x: (rel ? cur.x : 0) + num(), y: cur.y); p.addLine(to: cur); lastCtrl = nil
      case "V": cur = CGPoint(x: cur.x, y: (rel ? cur.y : 0) + num()); p.addLine(to: cur); lastCtrl = nil
      case "C":
        let c1 = CGPoint(x: o.x + num(), y: o.y + num()), c2 = CGPoint(x: o.x + num(), y: o.y + num()), e = CGPoint(x: o.x + num(), y: o.y + num())
        p.addCurve(to: e, control1: c1, control2: c2); cur = e; lastCtrl = c2
      case "S":
        let c1 = lastCtrl.map { CGPoint(x: 2 * cur.x - $0.x, y: 2 * cur.y - $0.y) } ?? cur
        let c2 = CGPoint(x: o.x + num(), y: o.y + num()), e = CGPoint(x: o.x + num(), y: o.y + num())
        p.addCurve(to: e, control1: c1, control2: c2); cur = e; lastCtrl = c2
      case "Q":
        let c = CGPoint(x: o.x + num(), y: o.y + num()), e = CGPoint(x: o.x + num(), y: o.y + num())
        p.addQuadCurve(to: e, control: c); cur = e; lastCtrl = nil
      case "A":
        let rx = num(), ry = num(), rot = num(), large = flag(), sweep = flag()
        let e = CGPoint(x: o.x + num(), y: o.y + num())
        arc(&p, from: cur, to: e, rx: rx, ry: ry, rotation: rot, large: large, sweep: sweep); cur = e; lastCtrl = nil
      default: k += 1
      }
    }
    return p
  }

  /// an SVG elliptical arc as cubic curves (the endpoint-to-center conversion of the SVG spec, F.6.5)
  static func arc(_ p: inout Path, from a: CGPoint, to b: CGPoint, rx rx0: CGFloat, ry ry0: CGFloat, rotation: CGFloat, large: Bool, sweep: Bool) {
    var rx = abs(rx0), ry = abs(ry0)
    if rx == 0 || ry == 0 || a == b { p.addLine(to: b); return }
    let phi = rotation * .pi / 180, cosP = cos(phi), sinP = sin(phi)
    let dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2
    let x1 = cosP * dx + sinP * dy, y1 = -sinP * dx + cosP * dy
    let lambda = (x1 * x1) / (rx * rx) + (y1 * y1) / (ry * ry)
    if lambda > 1 { rx *= sqrt(lambda); ry *= sqrt(lambda) }
    let num = rx * rx * ry * ry - rx * rx * y1 * y1 - ry * ry * x1 * x1
    let den = rx * rx * y1 * y1 + ry * ry * x1 * x1
    var co = sqrt(max(0, num / den))
    if large == sweep { co = -co }
    let cx1 = co * rx * y1 / ry, cy1 = -co * ry * x1 / rx
    let cx = cosP * cx1 - sinP * cy1 + (a.x + b.x) / 2, cy = sinP * cx1 + cosP * cy1 + (a.y + b.y) / 2
    func angle(_ ux: CGFloat, _ uy: CGFloat, _ vx: CGFloat, _ vy: CGFloat) -> CGFloat {
      let s: CGFloat = ux * vy - uy * vx < 0 ? -1 : 1
      let d = max(-1, min(1, (ux * vx + uy * vy) / (sqrt(ux * ux + uy * uy) * sqrt(vx * vx + vy * vy))))
      return s * acos(d)
    }
    let t1 = angle(1, 0, (x1 - cx1) / rx, (y1 - cy1) / ry)
    var dt = angle((x1 - cx1) / rx, (y1 - cy1) / ry, (-x1 - cx1) / rx, (-y1 - cy1) / ry)
    if !sweep && dt > 0 { dt -= 2 * .pi } else if sweep && dt < 0 { dt += 2 * .pi }
    let n = Int(ceil(abs(dt) / (.pi / 2)))
    let step = dt / CGFloat(n), kappa = 4 / 3 * tan(step / 4)
    func pt(_ t: CGFloat) -> CGPoint { CGPoint(x: cx + rx * cos(t) * cosP - ry * sin(t) * sinP, y: cy + rx * cos(t) * sinP + ry * sin(t) * cosP) }
    func deriv(_ t: CGFloat) -> CGPoint { CGPoint(x: -rx * sin(t) * cosP - ry * cos(t) * sinP, y: -rx * sin(t) * sinP + ry * cos(t) * cosP) }
    var t = t1
    for _ in 0..<n {
      let p0 = pt(t), p3 = pt(t + step), d0 = deriv(t), d3 = deriv(t + step)
      p.addCurve(to: p3, control1: CGPoint(x: p0.x + kappa * d0.x, y: p0.y + kappa * d0.y), control2: CGPoint(x: p3.x - kappa * d3.x, y: p3.y - kappa * d3.y))
      t += step
    }
  }
}

/// "What is this?" and Close as the site draws them (site.css .icon-button): the drawing, 18 points in the look's soft
/// grey, in a 36-point target (44 on a phone); with the pointer on it, the ink on the raised background. The words are
/// its accessibility label.
struct IconButton: View {
  var kind: WIconKind
  var label: String
  var phone = false
  var action: () -> Void
  @Environment(\.look) var look
  @State private var hover = false
  var body: some View {
    Button(action: action) {
      WIcon(kind: kind, size: 18).foregroundStyle(hover ? look.ink : look.soft)
        .frame(width: phone ? 44 : 36, height: phone ? 44 : 36)
        .background(hover ? look.raise : .clear, in: RoundedRectangle(cornerRadius: 8))
        .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .onHover { hover = $0 }
    .accessibilityLabel(label)
  }
  /// how far the drawing sits inside its target: a row lines the drawing, not the target, up with its edge
  static func inset(phone: Bool) -> CGFloat { phone ? 13 : 9 }
}

/// the small triangle a fold opens with (site.css .fold > summary::before: 5 wide, 8 high, faint; turned down when open)
struct FoldMark: View {
  var open: Bool
  var color: Color
  var body: some View {
    Path { p in p.move(to: .zero); p.addLine(to: CGPoint(x: 5, y: 4)); p.addLine(to: CGPoint(x: 0, y: 8)); p.closeSubpath() }
      .fill(color).frame(width: 5, height: 8)
      .rotationEffect(.degrees(open ? 90 : 0))
      .accessibilityHidden(true)
  }
}

/// a box to tick, as the browser draws the site's checkboxes with accent-color: 18 square, filled in the accent when ticked
struct TickBox: View {
  var on: Bool
  @Environment(\.look) var look
  var body: some View {
    RoundedRectangle(cornerRadius: 4)
      .fill(on ? look.accent : look.field)
      .overlay(RoundedRectangle(cornerRadius: 4).stroke(on ? look.accent : look.faint, lineWidth: 1))
      .overlay { if on { WIcon(kind: .tick, size: 14).foregroundStyle(look.onAccent) } }
      .frame(width: 18, height: 18)
  }
}

/// the mark beside a step of the plan (site.css .plan .step > .box): an empty ring to come, a ring with a dot now, a filled
/// ring with a check done
struct StepMark: View {
  var state: String
  @Environment(\.look) var look
  var body: some View {
    ZStack {
      Circle().strokeBorder(state == "here" ? look.accent : look.faint, lineWidth: 1.5)
      if state == "done" {
        Circle().fill(look.faint)
        WIcon(kind: .check, size: 11, weight: 2).foregroundStyle(look.solid)
      } else if state == "here" {
        Circle().fill(look.accent).padding(3)
      }
    }
    .frame(width: 16, height: 16)
    .accessibilityLabel(state == "done" ? "Done" : state == "here" ? "Now" : "To come")
  }
}
