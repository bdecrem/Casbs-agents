import SwiftUI

/// A look may bring its own drawings for the types of project (Bart, Dec 17: a theme covers the colours and the
/// icons, the icons only in that theme). The drawings are the site's own (LOOK_ICONS in the Workshop's
/// lib/views.mjs): the d of an SVG path in a 16 × 16 box, one for the line and one for the stroke in the look's
/// accent. WIcon (Icons.swift) draws them; a look without a set keeps the site's standard drawings.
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
