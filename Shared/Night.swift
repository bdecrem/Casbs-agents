import SwiftUI

/// Night (Bart, Dec 17, 2026: the "night look" mockup, claude.ai/artifact/DCc4k3TLRPpwNUrvaQXLfx, approved): warm black
/// from the app icon, a copper accent kept for the one button, the icon's cream for the headings, Public Sans. The apps'
/// default look. The same key and colours are on the site (casbs-agents lib/look.mjs), where House stays the default.
/// Everything below in this file (the icon's scene, the opening, the lamp, the curve) is drawn in every look; only the
/// colours of the lamp follow the look.
extension Look {
  static let night = Look(key: "night", top: Color(hex: 0x0b0a09), bottom: Color(hex: 0x0b0a09), pane: Color(hex: 0x171513), raise: Color(hex: 0x24201c),
                          rule: Color(hex: 0xfdebdb).opacity(0.10),
                          ink: Color(hex: 0xf3e9df), soft: Color(hex: 0xa3968a), faint: Color(hex: 0x6d635a), accent: Color(hex: 0xf39a5c), onAccent: Color(hex: 0x2a1104),
                          field: Color(hex: 0x171513), fieldLine: Color(hex: 0xfdebdb).opacity(0.18), error: Color(hex: 0xff9b8f), dark: true,
                          composeBg: Color(hex: 0x171513), composeLine: Color(hex: 0xfdebdb).opacity(0.18), composeFocus: Color(hex: 0xfdebdb).opacity(0.34), composeShade: 0,
                          barSolid: Color(hex: 0x171513), solid: Color(hex: 0x171513),
                          headColor: Color(hex: 0xfdebdb), strongRuleColor: Color(hex: 0xfdebdb).opacity(0.18))

  /// the lamp of an empty conversation: Night's own values from the mockup (lampSvg); in another look the arm in its
  /// secondary, the head in its ink, the beam and the book in its accent
  var lamp: LampColors {
    if key == "night" {
      return LampColors(base: Color(hex: 0x2b2520), arm: Color(hex: 0xcdbba9), head: Color(hex: 0xe8d5c1), beam: Color(hex: 0xf39a5c),
                        book: RGB(0xf39a5c), bookGlow: RGB(0xffb27a))
    }
    return LampColors(base: raise, arm: soft, head: ink, beam: accent, book: nil, bookGlow: nil, accent: accent)
  }
}

struct LampColors {
  var base: Color, arm: Color, head: Color, beam: Color
  /// the book breathes between these two (Night); in another look between the accent and the accent a little lighter
  var book: RGB?, bookGlow: RGB?
  var accent: Color? = nil
  func bookColor(_ x: Double) -> Color {
    if let book, let bookGlow { return book.mix(bookGlow, x).color }
    return (accent ?? beam).blend(.white, 0.22 * x)
  }
}

/// a colour as three numbers, so the opening and the lamp can move between two
struct RGB {
  var r: Double, g: Double, b: Double
  init(_ hex: UInt32) { r = Double((hex >> 16) & 0xff) / 255; g = Double((hex >> 8) & 0xff) / 255; b = Double(hex & 0xff) / 255 }
  init(r: Double, g: Double, b: Double) { self.r = r; self.g = g; self.b = b }
  func mix(_ o: RGB, _ x: Double) -> RGB { RGB(r: r + (o.r - r) * x, g: g + (o.g - g) * x, b: b + (o.b - b) * x) }
  var color: Color { Color(.sRGB, red: r, green: g, blue: b, opacity: 1) }
}

extension Color {
  /// this colour moved toward another (sRGB)
  func blend(_ other: Color, _ x: Double) -> Color {
    #if os(macOS)
    let a = NSColor(self).usingColorSpace(.sRGB) ?? .black, b = NSColor(other).usingColorSpace(.sRGB) ?? .black
    let (ar, ag, ab) = (Double(a.redComponent), Double(a.greenComponent), Double(a.blueComponent))
    let (br, bg, bb) = (Double(b.redComponent), Double(b.greenComponent), Double(b.blueComponent))
    #else
    var ar: CGFloat = 0, ag: CGFloat = 0, ab: CGFloat = 0, aa: CGFloat = 0, br: CGFloat = 0, bg: CGFloat = 0, bb: CGFloat = 0, ba: CGFloat = 0
    UIColor(self).getRed(&ar, green: &ag, blue: &ab, alpha: &aa)
    UIColor(other).getRed(&br, green: &bg, blue: &bb, alpha: &ba)
    #endif
    return RGB(r: Double(ar), g: Double(ag), b: Double(ab)).mix(RGB(r: Double(br), g: Double(bg), b: Double(bb)), x).color
  }
}

// ---- motion

/// The mockup's one curve, cubic-bezier(.3, .7, .2, 1): quick off the mark, settling. Every transition in the app uses it.
enum Motion {
  static func curve(_ duration: Double) -> Animation { .timingCurve(0.3, 0.7, 0.2, 1, duration: duration) }
  /// a project sliding in over the list, and back (the mockup's 0.6 s)
  static let slide: Animation = curve(0.6)
  /// the + button's dip
  static let dip: Animation = curve(0.15)

  /// the same curve as a function, for what is drawn frame by frame (the opening): y at x, by bisection on the bezier
  static func ease(_ x: Double) -> Double {
    if x <= 0 { return 0 }
    if x >= 1 { return 1 }
    let x1 = 0.3, y1 = 0.7, x2 = 0.2, y2 = 1.0
    func bez(_ t: Double, _ a: Double, _ b: Double) -> Double {
      let u = 1.0 - t
      return 3.0 * u * u * t * a + 3.0 * u * t * t * b + t * t * t
    }
    var lo = 0.0, hi = 1.0
    for _ in 0..<40 {
      let mid = (lo + hi) / 2.0
      if bez(mid, x1, x2) < x { lo = mid } else { hi = mid }
    }
    return bez((lo + hi) / 2.0, y1, y2)
  }

  /// ease-in-out (the lamp's sway and breath: the mockup's keySplines .45 0 .55 1, and CSS ease-in-out)
  static func inOut(_ x: Double) -> Double {
    let t = max(0.0, min(1.0, x))
    return t * t * (3.0 - 2.0 * t)
  }
}

/// A button drawn exactly as its label says, disabled or not.
struct FlatStyle: ButtonStyle {
  func makeBody(configuration: Configuration) -> some View { configuration.label }
}

/// the + button: dips to 0.86 under the finger, on the curve
struct DipStyle: ButtonStyle {
  @Environment(\.accessibilityReduceMotion) var reduceMotion
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .scaleEffect(configuration.isPressed && !reduceMotion ? 0.86 : 1)
      .animation(Motion.dip, value: configuration.isPressed)
  }
}

// ---- the opening

/// The opening on a cold start. Bart, Dec 18: "slow down the startup animation by at least half so the user can see
/// it, watch light turn on etc, to make it a satisfying mini experience" (the first version, Dec 17, ran in 1.15 s and
/// was over before anyone saw the light come on). In seconds from the first frame:
///   0.00-0.20  the house in the dark, as the launch picture
///   0.20-0.85  the window glass lights, #5c2a0f to #fdebdb, eased in and out so the eye follows it
///   0.70-1.20  the book on the desk, #3a1806 to #ee9459
///   1.00-1.45  "Workshop" fades in, rising 8
///   1.45-1.85  a hold to read it
///   1.85-2.45  the scene shrinks into the header's mark, the brown fades to the look's page (1.90-2.40), the word goes
///   2.20-      the rows rise, 14 points, 0.40 s each, 0.07 apart (the first six; below that with the sixth)
///   2.25-2.60  the header's word slides in beside the mark
///   2.30-2.75  the bar at the bottom slides up 16
/// With three projects the list is in place at 2.74 s, with six or more at 2.95. Every value is a function of the time,
/// so a frame at any time can be drawn (WorkshopOpeningAt, WorkshopOpeningFrames).
enum Opening {
  static let glass = (0.20, 0.85), book = (0.70, 1.20), word = (1.00, 1.45), wordOut = (1.85, 2.10)
  static let hold = 1.85
  /// how long the scene waits at its hold for the list before it fades away over whatever is there
  static let patience = 2.0
  static let shrink = (1.85, 2.45), backdrop = (1.90, 2.40)
  static let title = (2.25, 2.60), bar = (2.30, 2.75)
  static let rowsStart = 2.20, rowGap = 0.07, rowRise = 0.40, rowCap = 6
  static let end = rowsStart + Double(rowCap - 1) * rowGap + rowRise

  /// a light coming on at t: eased in and out, so it is seen to start, grow and settle
  static func lit(_ t: Double, _ r: (Double, Double)) -> Double { Motion.inOut((t - r.0) / (r.1 - r.0)) }
  /// how far a step has gone at t, on the curve
  static func p(_ t: Double, _ r: (Double, Double)) -> Double { Motion.ease((t - r.0) / (r.1 - r.0)) }
  /// a row's rise (0 to 1) at t
  static func row(_ i: Int, _ t: Double) -> Double {
    let s = rowsStart + Double(min(i, rowCap - 1)) * rowGap
    return Motion.ease((t - s) / rowRise)
  }

  /// where the scene is at the start, in a screen of this size: the mockup's 300-point square, centred across, its middle
  /// 82 above the screen's (190 of 844 from the top, the middle at 340); the word's middle 151.5 below it
  static func startRect(_ screen: CGSize) -> CGRect {
    CGRect(x: (screen.width - 300) / 2, y: screen.height / 2 - 82 - 150, width: 300, height: 300)
  }
  static func wordY(_ screen: CGSize) -> CGFloat { screen.height / 2 + 151.5 }
  /// the ground line, where the page's brown turns darker: 288.28 of the 300 (790 in the drawing)
  static func ground(_ screen: CGSize) -> CGFloat { startRect(screen).minY + 300 * 984 / 1024 }

  static let brown = RGB(0x3a1806), ground = RGB(0x2a1104)
  static let glassFrom = RGB(0x5c2a0f), glassTo = RGB(0xfdebdb), bookFrom = RGB(0x3a1806), bookTo = RGB(0xee9459)
}

/// The opening's clock. The scene over the app and the projects' list each read it inside their own TimelineView, so
/// only those two are drawn again every frame: never the app's whole content, and never the open project beside the
/// list (build 6 pushed the time down as an environment value from one TimelineView round everything; Bart, Dec 18:
/// "App freezes on launch for me").
@MainActor @Observable
final class OpeningClock {
  /// the opening is on: the list follows the clock (false: the list is simply there)
  var running: Bool
  var started = Date()
  /// when the list was there and the scene left its hold for the mark
  var resumed: Date?
  /// pictures: the opening held at this time
  var frozen: Double?
  init(running: Bool, frozen: Double? = nil) { self.running = running; self.frozen = frozen }

  /// seconds since the first frame; it stops at the hold until `resumed`
  func time(_ now: Date) -> Double {
    if let frozen { return frozen }
    if let resumed { return Opening.hold + now.timeIntervalSince(resumed) }
    return min(now.timeIntervalSince(started), Opening.hold)
  }
}

/// where the header's mark is on the screen, for the scene to land on
struct MarkFrameKey: PreferenceKey {
  static let defaultValue: CGRect = .zero
  static func reduce(value: inout CGRect, nextValue: () -> CGRect) { let n = nextValue(); if n != .zero { value = n } }
}

/// The opening's own layer, over the list: the page in the icon's brown with its darker ground, the scene, the word.
/// At `t` from the first frame; `mark` is where the scene lands (the header's mark), `screen` the screen's size.
struct OpeningLayer: View {
  var t: Double
  var mark: CGRect
  var screen: CGSize

  var body: some View {
    let from = Opening.startRect(screen)
    let k = CGFloat(Opening.p(t, Opening.shrink))
    let to = mark == .zero ? from : mark
    let size = from.width + (to.width - from.width) * k
    let cx = from.midX + (to.midX - from.midX) * k, cy = from.midY + (to.midY - from.midY) * k
    // the corner grows to the mark's 8 at 32, in points on the screen
    let radius = 8.0 * k * (to.width / 32.0)
    let wordIn = Opening.p(t, Opening.word), wordOut = Opening.p(t, Opening.wordOut)
    ZStack(alignment: .topLeading) {
      VStack(spacing: 0) {
        Opening.brown.color.frame(height: Opening.ground(screen))
        Opening.ground.color
      }
      .opacity(1.0 - Opening.p(t, Opening.backdrop))
      Text("Workshop")
        .font(.custom("PublicSans-SemiBold", size: 34)).tracking(-0.51)
        .foregroundStyle(Color(hex: 0xfdebdb))
        .fixedSize()
        .position(x: screen.width / 2, y: Opening.wordY(screen) + 8.0 * (1.0 - wordIn))
        .opacity(wordIn * (1.0 - wordOut))
      WorkshopScene(glass: Opening.glassFrom.mix(Opening.glassTo, Opening.lit(t, Opening.glass)).color,
                    book: Opening.bookFrom.mix(Opening.bookTo, Opening.lit(t, Opening.book)).color)
        .frame(width: size, height: size)
        .clipShape(RoundedRectangle(cornerRadius: radius, style: .continuous))
        .position(x: cx, y: cy)
    }
    .frame(width: screen.width, height: screen.height, alignment: .topLeading)
    .allowsHitTesting(false)
    .accessibilityHidden(true)
  }
}

/// The first frame without the word: what the system shows while the app starts (the launch image), so there is no flash
/// between it and the opening. Drawn once into iOS/Assets.xcassets/LaunchScene by the Mac app (-WorkshopLaunchImages).
struct LaunchPicture: View {
  var size: CGSize
  var body: some View {
    OpeningLayer(t: 0, mark: .zero, screen: size).frame(width: size.width, height: size.height)
  }
}

// ---- the icon's scene

/// The app icon's picture (brand/icon-fullbleed.svg, as the mockup's art()): a modern workshop under a palm, the window
/// lit, a desk lamp and a book on the desk. Vector, so it stays sharp at 300 points and at 32; the glass and the book are
/// coloured by the caller (the opening lights them).
struct WorkshopScene: View {
  var glass: Color = Color(hex: 0xfdebdb)
  var book: Color = Color(hex: 0xee9459)

  static let fronds: [Path] = [
    "M780 800 C774 480 752 330 720 214 L752 210 C790 330 810 480 818 800 Z",
    "M736 206 Q607.7 85.5 484.9 169.9 Q588 158.9 736 206 Z",
    "M736 206 Q673.4 48.3 573.4 71 Q619.7 102 736 206 Z",
    "M736 206 Q759.9 70.3 710.9 49.4 Q684.6 80.9 736 206 Z",
    "M736 206 Q821.2 100.3 831 64.3 Q755.3 62.3 736 206 Z",
    "M736 206 Q869.3 129.7 943.8 114.8 Q831.3 63.9 736 206 Z",
    "M736 206 Q884.5 183.5 1000 214.7 Q877.9 107.7 736 206 Z",
    "M736 206 Q619.9 161.8 542.8 281.8 Q639.6 235.2 736 206 Z",
    "M736 206 Q837.7 234.8 938.8 285.6 Q857.4 161.4 736 206 Z",
  ].map(SVGPath.parse)
  static let arm = SVGPath.parse("M462 720 L482 655 L532 636")
  static let head = SVGPath.parse("M522 622 L562 644 L542 668 Z")
  static let roof = SVGPath.parse("M70 452 L512 492 L954 452 L954 482 L512 526 L70 482 Z")

  var body: some View {
    Canvas { ctx, size in
      let s = min(size.width, size.height) / 1024.0
      ctx.scaleBy(x: s, y: s)
      // the drawing's own transform: scale(1.6) translate(-385 -175)
      ctx.scaleBy(x: 1.6, y: 1.6)
      ctx.translateBy(x: -385, y: -175)
      func rect(_ x: CGFloat, _ y: CGFloat, _ w: CGFloat, _ h: CGFloat, _ c: Color) { ctx.fill(Path(CGRect(x: x, y: y, width: w, height: h)), with: .color(c)) }
      rect(-2000, -2000, 5000, 5000, Color(hex: 0x3a1806))
      // the palm: translate(799 800) scale(0.75) translate(-799 -800)
      var palm = ctx
      palm.translateBy(x: 799, y: 800); palm.scaleBy(x: 0.75, y: 0.75); palm.translateBy(x: -799, y: -800)
      for f in Self.fronds { palm.fill(f, with: .color(Color(hex: 0x9a4a17))) }
      palm.fill(Path(ellipseIn: CGRect(x: 712, y: 182, width: 48, height: 48)), with: .color(Color(hex: 0x9a4a17)))
      rect(-2000, 790, 5000, 2000, Color(hex: 0x2a1104))
      rect(210, 500, 604, 290, Color(hex: 0xc8692e))
      rect(420, 540, 270, 250, glass)
      rect(552, 540, 8, 250, Color(hex: 0xc8692e))
      ctx.stroke(Self.arm, with: .color(Color(hex: 0x3a1806)), style: StrokeStyle(lineWidth: 9, lineCap: .round))
      ctx.fill(Self.head, with: .color(Color(hex: 0x3a1806)))
      rect(440, 720, 230, 12, Color(hex: 0x3a1806))
      rect(576, 698, 74, 12, book)
      rect(260, 600, 96, 190, Color(hex: 0x3a1806))
      ctx.fill(Self.roof, with: .color(Color(hex: 0xfdebdb)))
      rect(110, 470, 16, 322, Color(hex: 0xfdebdb))
      rect(900, 470, 16, 322, Color(hex: 0xfdebdb))
    }
    .accessibilityHidden(true)
  }
}

/// the header's mark: the scene at 32 points with an 8-point corner
struct WorkshopMark: View {
  var size: CGFloat = 32
  var body: some View {
    WorkshopScene().frame(width: size, height: size)
      .clipShape(RoundedRectangle(cornerRadius: size * 0.25, style: .continuous))
  }
}

// ---- the lamp

/// An empty conversation (Bart, Dec 17): the icon's desk lamp waits, its head swaying about the joint, -2.2° to +2.4° and
/// back over 7 s; its beam breathes 24% to 40% and the book glows over 5.2 s. From the mockup's lampSvg (viewBox
/// 430 600 260 140), 268 points wide. With Reduce Motion it stands still. `at` fixes the time (pictures).
struct DeskLamp: View {
  var width: CGFloat = 268
  var at: Double? = nil
  @Environment(\.look) var look
  @Environment(\.accessibilityReduceMotion) var reduceMotion

  static let head = SVGPath.parse("M522 622 L562 644 L542 668 Z")
  static let arm = SVGPath.parse("M462 721 L482 655 L532 636")
  static let beam = SVGPath.parse("M561 645 L545 666 L590 721 L674 721 Z")

  var body: some View {
    let k = width / 260.0
    // room around the drawing, for the beam as it swings
    let pad: CGFloat = 16
    Group {
      if reduceMotion { draw(0) } else if let at { draw(at) } else {
        TimelineView(.animation) { ctx in draw(ctx.date.timeIntervalSinceReferenceDate) }
      }
    }
    .frame(width: width + 2 * pad, height: 140 * k + 2 * pad)
    .padding(-pad)
    .frame(width: width, height: 140 * k)
    .accessibilityHidden(true)
  }

  func draw(_ time: Double) -> some View {
    let still = reduceMotion
    // the sway: a 7 s round trip, eased each way
    let sway = time.truncatingRemainder(dividingBy: 7.0) / 3.5
    let swing = sway <= 1.0 ? Motion.inOut(sway) : 1.0 - Motion.inOut(sway - 1.0)
    let angle = still ? 0.0 : -2.2 + 4.6 * swing
    // the breath: 5.2 s, up and down, eased
    let b = time.truncatingRemainder(dividingBy: 5.2) / 2.6
    let breath = still ? 0.0 : (b <= 1.0 ? Motion.inOut(b) : 1.0 - Motion.inOut(b - 1.0))
    let colors = look.lamp
    return Canvas { ctx, size in
      let k = (size.width - 32) / 260.0
      ctx.translateBy(x: 16, y: 16)
      ctx.scaleBy(x: k, y: k)
      ctx.translateBy(x: -430, y: -600)
      ctx.fill(Path(roundedRect: CGRect(x: 436, y: 721, width: 244, height: 8), cornerRadius: 4), with: .color(colors.base))
      var head = ctx
      head.translateBy(x: 532, y: 636); head.rotate(by: .degrees(angle)); head.translateBy(x: -532, y: -636)
      head.fill(Self.beam, with: .color(colors.beam.opacity(0.24 + 0.16 * breath)))
      head.fill(Self.head, with: .color(colors.head))
      ctx.stroke(Self.arm, with: .color(colors.arm), style: StrokeStyle(lineWidth: 7, lineCap: .round, lineJoin: .round))
      ctx.fill(Path(ellipseIn: CGRect(x: 527, y: 631, width: 10, height: 10)), with: .color(colors.arm))
      ctx.fill(Path(roundedRect: CGRect(x: 584, y: 711, width: 70, height: 10), cornerRadius: 2), with: .color(colors.bookColor(breath)))
    }
  }
}

// ---- the mockup's own small drawings

/// one of the mockup's small drawings, from its SVG: a path in a box of `box` (width, height), stroked `width` thick in
/// the box's units, or filled
struct LineIcon: View {
  var d: String
  var box: CGSize
  var width: CGFloat = 0
  var fill = false
  var height: CGFloat? = nil
  var body: some View {
    let h = height ?? box.height
    let s = h / box.height
    let shape = BoxShape(path: SVGPath.parse(d), box: box)
    Group {
      if fill { shape.fill() } else { shape.stroke(style: StrokeStyle(lineWidth: width * s, lineCap: .round, lineJoin: .round)) }
    }
    .frame(width: box.width * s, height: h)
    .accessibilityHidden(true)
  }
  struct BoxShape: Shape {
    var path: Path
    var box: CGSize
    func path(in rect: CGRect) -> Path {
      let s = rect.height / box.height
      return path.applying(CGAffineTransform(translationX: rect.minX, y: rect.minY).scaledBy(x: s, y: s))
    }
  }

  /// the mockup's (ico in its source)
  static let back = LineIcon(d: "M11 3L3 11l8 8", box: CGSize(width: 14, height: 22), width: 2.4)
  static let search = LineIcon(d: "M14 8.5A5.5 5.5 0 1 1 3 8.5A5.5 5.5 0 1 1 14 8.5ZM13 13l4 4", box: CGSize(width: 20, height: 20), width: 1.8)
  static let plus = LineIcon(d: "M11 4v14M4 11h14", box: CGSize(width: 22, height: 22), width: 2.4)
  static let up = LineIcon(d: "M9 15V3M3.5 8.5L9 3l5.5 5.5", box: CGSize(width: 18, height: 18), width: 2.2)
}

/// the mockup's three dots: 24 × 6, circles of 2.4 at 3, 12 and 21
struct Dots: View {
  var body: some View {
    Canvas { ctx, _ in
      for x in [3.0, 12.0, 21.0] { ctx.fill(Path(ellipseIn: CGRect(x: x - 2.4, y: 0.6, width: 4.8, height: 4.8)), with: .foreground) }
    }
    .frame(width: 24, height: 6)
    .accessibilityHidden(true)
  }
}
