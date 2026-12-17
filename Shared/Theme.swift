import SwiftUI
import CoreText

/// The site's looks (public/site.css, [data-theme]): House (the default), Light, Dark and Blueprint (its own file,
/// Blueprint.swift), the same values, so the app and casbs.ola.cx look like one thing. Sources, outputs and the plan sit on "paper",
/// light in every look, set in Source Serif 4; everything else is Instrument Sans.
struct Look: Equatable {
  var key: String
  var top: Color          // the page; House is a dark fall from top to bottom
  var bottom: Color
  var pane: Color
  var raise: Color
  var rule: Color
  var ink: Color
  var soft: Color
  var faint: Color
  var accent: Color
  var onAccent: Color
  var field: Color
  var fieldLine: Color
  var error: Color
  var dark: Bool
  // what the conversation's box to write in is drawn with, the bar over a table of sources, a menu, a solid pane
  var composeBg: Color = .clear
  var composeLine: Color = .clear
  var composeFocus: Color = .clear
  var composeShade: Double = 0
  var barSolid: Color = .clear
  var solid: Color = .clear

  static let paper = Color(hex: 0xf5f2ec), paperInk = Color(hex: 0x1d1b18), paperRule = Color(hex: 0xe3ded4), paperSoft = Color(hex: 0x7a756c)

  static let house = Look(key: "house", top: Color(hex: 0x2e2f33), bottom: Color(hex: 0x151618), pane: .white.opacity(0.035), raise: .white.opacity(0.08), rule: .white.opacity(0.09),
                          ink: Color(hex: 0xefeeec), soft: Color(hex: 0xa5a4a0), faint: Color(hex: 0x74736f), accent: Color(hex: 0xee9459), onAccent: Color(hex: 0x22140a),
                          field: .white.opacity(0.06), fieldLine: Color(hex: 0x74736f), error: Color(hex: 0xffa08f), dark: true,
                          composeBg: .white.opacity(0.06), composeLine: .white.opacity(0.13), composeFocus: .white.opacity(0.34), composeShade: 0.16, barSolid: Color(hex: 0x2a2b2f), solid: Color(hex: 0x1c1d20))
  static let light = Look(key: "light", top: Color(hex: 0xf4f4f2), bottom: Color(hex: 0xf4f4f2), pane: .white, raise: Color(hex: 0xefefec), rule: Color(hex: 0xe3e3df),
                          ink: Color(hex: 0x18181a), soft: Color(hex: 0x6c6c70), faint: Color(hex: 0x9a9a9e), accent: Color(hex: 0x18181a), onAccent: .white,
                          field: .white, fieldLine: Color(hex: 0x9a9a9e), error: Color(hex: 0xb3261e), dark: false,
                          composeBg: .white, composeLine: Color(hex: 0xd8d8d3), composeFocus: Color(hex: 0x9a9a9e), composeShade: 0.06, barSolid: Color(hex: 0xf7f7f5), solid: .white)
  static let darkLook = Look(key: "dark", top: Color(hex: 0x1b1c1e), bottom: Color(hex: 0x1b1c1e), pane: Color(hex: 0x222326), raise: Color(hex: 0x2d2e32), rule: Color(hex: 0x35363b),
                             ink: Color(hex: 0xececed), soft: Color(hex: 0x9c9da3), faint: Color(hex: 0x6b6c72), accent: Color(hex: 0x7fb0ff), onAccent: Color(hex: 0x0f1a2e),
                             field: Color(hex: 0x2d2e32), fieldLine: Color(hex: 0x6b6c72), error: Color(hex: 0xff9b8f), dark: true,
                             composeBg: Color(hex: 0x2a2b2f), composeLine: Color(hex: 0x3e3f45), composeFocus: Color(hex: 0x6b6c72), composeShade: 0.18, barSolid: Color(hex: 0x26272b), solid: Color(hex: 0x222326))

  static func named(_ key: String) -> Look { key == "light" ? .light : key == "dark" ? .darkLook : key == "blueprint" ? .blueprint : .house }
  static let names: [(String, String)] = [("house", "House"), ("light", "Light"), ("dark", "Dark"), ("blueprint", "Blueprint")]

  /// the page: House falls #2e2f33, #1d1e21 at 55%, #151618 (site.css --body); Light and Dark are flat
  var background: some View {
    LinearGradient(stops: key == "house" ? [.init(color: top, location: 0), .init(color: Color(hex: 0x1d1e21), location: 0.55), .init(color: bottom, location: 1)]
                   : [.init(color: top, location: 0), .init(color: bottom, location: 1)], startPoint: .top, endPoint: .bottom).ignoresSafeArea()
  }
  static let paperAccent = Color(hex: 0x9a4a17)
}

private struct LookKey: EnvironmentKey { static let defaultValue = Look.house }
extension EnvironmentValues {
  var look: Look { get { self[LookKey.self] } set { self[LookKey.self] = newValue } }
}

enum WFont {
  static func register() {
    for name in ["InstrumentSans-Regular", "InstrumentSans-Medium", "InstrumentSans-SemiBold", "SourceSerif4-Regular", "SourceSerif4-SemiBold", "SourceSerif4-Italic"] {
      if let url = Bundle.main.url(forResource: name, withExtension: "ttf") {
        CTFontManagerRegisterFontsForURL(url as CFURL, .process, nil)
      }
    }
  }
  enum W { case regular, medium, semibold }
  static func sans(_ size: CGFloat, _ w: W = .regular) -> Font {
    .custom(w == .semibold ? "InstrumentSans-SemiBold" : w == .medium ? "InstrumentSans-Medium" : "InstrumentSans-Regular", size: size)
  }
  static func serif(_ size: CGFloat, _ w: W = .regular, italic: Bool = false) -> Font {
    .custom(italic ? "SourceSerif4-Italic" : w == .regular ? "SourceSerif4-Regular" : "SourceSerif4-SemiBold", size: size)
  }
}

/// sizes as the site sets them (public/site.css): 15 px text, 14 for steps, the overview and the bars, 13 for small
/// print, 36 for a page's title (28 on a phone); on a phone 16, since a field under 16 makes an iPhone zoom
enum Size {
  #if os(macOS)
  static let body: CGFloat = 15, small: CGFloat = 14, tiny: CGFloat = 13, title: CGFloat = 36, heading: CGFloat = 17, side: CGFloat = 14
  #else
  static let body: CGFloat = 16, small: CGFloat = 15, tiny: CGFloat = 13, title: CGFloat = 28, heading: CGFloat = 17, side: CGFloat = 15
  #endif
}

extension Color {
  init(hex: UInt32) {
    self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
  }
}

/// the site's button (.button): solid in the accent, 8 round, 44 high (36 small), 16 semibold (15 small); "quiet" is
/// .button.secondary, the field's colour with a faint line
struct WButton: ButtonStyle {
  @Environment(\.look) var look
  @Environment(\.isEnabled) var enabled
  var quiet = false
  var small = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(WFont.sans(small ? 15 : 16, .semibold))
      .padding(.horizontal, small ? 14 : 20)
      .frame(minHeight: small ? 36 : 44)
      .foregroundStyle(quiet ? look.ink : look.onAccent)
      .background(quiet ? look.field : look.accent, in: RoundedRectangle(cornerRadius: 8))
      .overlay(RoundedRectangle(cornerRadius: 8).stroke(quiet ? look.faint : look.accent, lineWidth: 1))
      .opacity(!enabled ? 0.5 : configuration.isPressed ? 0.8 : 1)
      .contentShape(Rectangle())
  }
}

/// a text field as the site draws one: 46 high, a faint line, 3 round, 17 px
struct WField: TextFieldStyle {
  @Environment(\.look) var look
  func _body(configuration: TextField<Self._Label>) -> some View {
    configuration
      .textFieldStyle(.plain)
      .font(WFont.sans(17))
      .foregroundStyle(look.ink)
      .padding(.horizontal, 12)
      .frame(minHeight: 46)
      .background(look.field, in: RoundedRectangle(cornerRadius: 3))
      .overlay(RoundedRectangle(cornerRadius: 3).stroke(look.fieldLine, lineWidth: 1))
  }
}

/// "2026-12-17T17:21:40.867Z" as the site writes a day: "Dec 17"
func dayOf(_ iso: String) -> String {
  let f = ISO8601DateFormatter()
  f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
  guard let d = f.date(from: iso) ?? ISO8601DateFormatter().date(from: iso) else { return "" }
  let out = DateFormatter()
  out.dateFormat = Calendar.current.isDate(d, equalTo: Date(), toGranularity: .year) ? "MMM d" : "MMM d, yyyy"
  return out.string(from: d)
}
