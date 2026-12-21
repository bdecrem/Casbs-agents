import SwiftUI

/// Blueprint (Bart, Dec 17, 2026; the values of ola.cx/design/casbs-agents/workshop and of [data-theme="blueprint"]
/// in the site's public/site.css): drafting blue, white line, and the red pencil an engineer marks a drawing with.
/// The look brings its own icons for the types of project, the same drawings as the site's.
extension Look {
  static let blueprint = Look(key: "blueprint", top: Color(hex: 0x10233b), bottom: Color(hex: 0x10233b), pane: Color(hex: 0x152b47), raise: Color(hex: 0x1f3a5c), rule: Color(hex: 0x2a4668),
                              ink: Color(hex: 0xeaf1f8), soft: Color(hex: 0xa3b7cd), faint: Color(hex: 0x7089a4), accent: Color(hex: 0xff8a78), onAccent: Color(hex: 0x33100a),
                              field: Color(hex: 0x1f3a5c), fieldLine: Color(hex: 0x7089a4), error: Color(hex: 0xffd27a), dark: true,
                              composeBg: Color(hex: 0x1b3454), composeLine: Color(hex: 0x33527a), composeFocus: Color(hex: 0x7089a4), composeShade: 0.16, barSolid: Color(hex: 0x1a3352), solid: Color(hex: 0x152b47))

  /// a lamp, a pencil, a balance and a megaphone in white line; the mark is the stroke in the red pencil:
  /// the lamp's light, the line the pencil drew, the balance's beam, the megaphone's sound
  static let blueprintIcons: [String: LookIcon] = [
    "researcher": LookIcon(line: "M3.6 8.2 6 2.6h4l2.4 5.6zM8 8.2v5.2M5.2 13.4h5.6", mark: "M4.2 10.2l-.8 1.6M11.8 10.2l.8 1.6"),
    "reviewer": LookIcon(line: "M2.6 13.4l.8-3.3 7.4-7.4q.85-.85 1.7 0l.8.8q.85.85 0 1.7l-7.4 7.4zM9.6 3.9l2.5 2.5M3.4 10.1l2.5 2.5", mark: "M8.2 13.4h5.4"),
    "factchecker": LookIcon(line: "M8 2.6v10.6M5.3 13.2h5.4M3.2 4.4 1.5 9h3.4zM1.5 9c0 2.27 3.4 2.27 3.4 0M12.8 4.4 11.1 9h3.4zM11.1 9c0 2.27 3.4 2.27 3.4 0", mark: "M3.2 4.4h9.6"),
    "reporter": LookIcon(line: "M2.4 6.7v2.6h2.2l5.8 3.2V3.5L4.6 6.7zM4.6 6.7v2.6M5.3 9.7l.9 3.3h1.7l-.8-2.4", mark: "M12.6 6.4q1.16 1.6 0 3.2"),
  ]
}
