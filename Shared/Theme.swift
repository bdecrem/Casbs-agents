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

  static let paper = Color(hex: 0xf5f2ec), paperInk = Color(hex: 0x1d1b18), paperRule = Color(hex: 0xe3ded4), paperSoft = Color(hex: 0x7a756c)

  static let house = Look(key: "house", top: Color(hex: 0x2e2f33), bottom: Color(hex: 0x151618), pane: .white.opacity(0.035), raise: .white.opacity(0.08), rule: .white.opacity(0.09),
                          ink: Color(hex: 0xefeeec), soft: Color(hex: 0xa5a4a0), faint: Color(hex: 0x74736f), accent: Color(hex: 0xee9459), onAccent: Color(hex: 0x22140a),
                          field: .white.opacity(0.06), fieldLine: .white.opacity(0.13), error: Color(hex: 0xffa08f), dark: true)
  static let light = Look(key: "light", top: Color(hex: 0xf4f4f2), bottom: Color(hex: 0xf4f4f2), pane: .white, raise: Color(hex: 0xefefec), rule: Color(hex: 0xe3e3df),
                          ink: Color(hex: 0x18181a), soft: Color(hex: 0x6c6c70), faint: Color(hex: 0x9a9a9e), accent: Color(hex: 0x18181a), onAccent: .white,
                          field: .white, fieldLine: Color(hex: 0xd8d8d3), error: Color(hex: 0xb3261e), dark: false)
  static let darkLook = Look(key: "dark", top: Color(hex: 0x1b1c1e), bottom: Color(hex: 0x1b1c1e), pane: Color(hex: 0x222326), raise: Color(hex: 0x2d2e32), rule: Color(hex: 0x35363b),
                             ink: Color(hex: 0xececed), soft: Color(hex: 0x9c9da3), faint: Color(hex: 0x6b6c72), accent: Color(hex: 0x7fb0ff), onAccent: Color(hex: 0x0f1a2e),
                             field: Color(hex: 0x2d2e32), fieldLine: Color(hex: 0x3e3f45), error: Color(hex: 0xff9b8f), dark: true)

  static func named(_ key: String) -> Look { key == "light" ? .light : key == "dark" ? .darkLook : key == "blueprint" ? .blueprint : .house }
  static let names: [(String, String)] = [("house", "House"), ("light", "Light"), ("dark", "Dark"), ("blueprint", "Blueprint")]

  var background: some View { LinearGradient(colors: [top, bottom], startPoint: .top, endPoint: .bottom).ignoresSafeArea() }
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

/// sizes as the site sets them: 17 px text in the conversation, 15 for steps and notes, 13 for small print
enum Size {
  #if os(macOS)
  static let body: CGFloat = 15, small: CGFloat = 13, tiny: CGFloat = 12, title: CGFloat = 22, heading: CGFloat = 17
  #else
  static let body: CGFloat = 17, small: CGFloat = 15, tiny: CGFloat = 13, title: CGFloat = 28, heading: CGFloat = 19
  #endif
}

extension Color {
  init(hex: UInt32) {
    self.init(.sRGB, red: Double((hex >> 16) & 0xff) / 255, green: Double((hex >> 8) & 0xff) / 255, blue: Double(hex & 0xff) / 255, opacity: 1)
  }
}

/// the site's button: solid in the accent, or quiet with a line around it
struct WButton: ButtonStyle {
  @Environment(\.look) var look
  @Environment(\.isEnabled) var enabled
  var quiet = false
  var small = false
  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(WFont.sans(small ? Size.small : Size.body, .medium))
      .padding(.horizontal, small ? 12 : 16).padding(.vertical, small ? 6 : 9)
      .foregroundStyle(quiet ? look.ink : look.onAccent)
      .background(quiet ? Color.clear : look.accent, in: RoundedRectangle(cornerRadius: 6))
      .overlay(RoundedRectangle(cornerRadius: 6).stroke(quiet ? look.fieldLine : .clear, lineWidth: 1))
      .opacity(!enabled ? 0.45 : configuration.isPressed ? 0.75 : 1)
      .contentShape(Rectangle())
  }
}

/// a text field as the site draws one: a quiet box with a line, 16 px or more so an iPhone does not zoom
struct WField: TextFieldStyle {
  @Environment(\.look) var look
  func _body(configuration: TextField<Self._Label>) -> some View {
    configuration
      .textFieldStyle(.plain)
      .font(WFont.sans(Size.body))
      .foregroundStyle(look.ink)
      .padding(.horizontal, 12).padding(.vertical, 10)
      .background(look.field, in: RoundedRectangle(cornerRadius: 6))
      .overlay(RoundedRectangle(cornerRadius: 6).stroke(look.fieldLine, lineWidth: 1))
  }
}

/// the four types of project, drawn from one icon set (SF Symbols); a look with its own drawings shows those instead
/// (TypeIcon in LookIcons.swift, which is what a screen draws)
func typeSymbol(_ type: String) -> String {
  switch type {
  case "researcher": return "book"
  case "reviewer": return "doc.text.magnifyingglass"
  case "factchecker": return "checkmark.circle"
  case "reporter": return "newspaper"
  default: return "folder"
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
