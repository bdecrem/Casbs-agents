import SwiftUI

/// Choosing the look (Bart, Dec 17: "we're going to have four themes, so put the themes in a better place where the
/// user can choose from 4 options"): one tile per look in `Look.names`, each a small picture of the app drawn from that
/// look's own values and its own icon for a type of project. A tap changes the look at once and saves it on the
/// account (`setLook`, the site's POST /look), so it follows the person to the site and the other app.
/// Mac: the Settings window (⌘, or "Look…" in the person's menu). iPhone: "Look" in the person's menu opens it.
struct LookChooser: View {
  @Environment(Workshop.self) var app
  @Environment(\.look) var look
  @Environment(\.dynamicTypeSize) var typeSize
  @ScaledMetric(relativeTo: .body) private var checkSize: CGFloat = 14
  #if os(macOS)
  @FocusState private var focused: Bool
  #endif

  var body: some View {
    // at the accessibility text sizes a name like "Blueprint" no longer fits under a tile half a phone wide: one a row
    TileGrid(oneColumn: typeSize.isAccessibilitySize) {
      ForEach(Look.names, id: \.0) { key, name in
        tile(key, name)
      }
    }
    #if os(macOS)
    // the keyboard: Tab reaches the tiles, the arrows move the choice (a group of radio buttons)
    .focusable()
    .focusEffectDisabled()
    .focused($focused)
    .onKeyPress(.leftArrow) { step(-1) }
    .onKeyPress(.rightArrow) { step(1) }
    .onKeyPress(.upArrow) { step(-1) }
    .onKeyPress(.downArrow) { step(1) }
    #endif
    .accessibilityElement(children: .contain)
  }

  func tile(_ key: String, _ name: String) -> some View {
    let on = look.key == key
    return Button { choose(key) } label: {
      VStack(spacing: 10) {
        LookMiniature()
          .environment(\.look, Look.named(key))
          .aspectRatio(4 / 3, contentMode: .fit)
          .clipShape(RoundedRectangle(cornerRadius: 8))
          .overlay(RoundedRectangle(cornerRadius: 8).stroke(look.rule, lineWidth: 1))
          // the current look: a ring 4 points out, in the ink of the look the chooser is shown in, and a check by
          // its name, so it does not rest on colour
          .overlay(RoundedRectangle(cornerRadius: 12).stroke(look.ink, lineWidth: 2).padding(-4).opacity(on ? 1 : 0))
          #if os(macOS)
          .overlay(RoundedRectangle(cornerRadius: 12).stroke(look.soft, style: StrokeStyle(lineWidth: 1, dash: [3, 3])).padding(-4).opacity(focused && on ? 1 : 0))
          #endif
        HStack(spacing: 5) {
          if on { WIcon(kind: .check, size: checkSize).foregroundStyle(look.ink) }
          Text(name).font(WFont.sans(Size.small, on ? .semibold : .regular)).foregroundStyle(on ? look.ink : look.soft)
            .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxWidth: .infinity)
      }
      .contentShape(Rectangle())
    }
    .buttonStyle(.plain)
    .accessibilityLabel(on ? "\(name), selected" : name)
    .accessibilityAddTraits(.isButton)
  }

  func choose(_ key: String) {
    guard key != look.key else { return }
    Task { await app.setLook(key) }
  }

  #if os(macOS)
  func step(_ by: Int) -> KeyPress.Result {
    let keys = Look.names.map(\.0)
    guard let i = keys.firstIndex(of: look.key) else { return .ignored }
    choose(keys[(i + by + keys.count) % keys.count])
    return .handled
  }
  #endif
}

/// The tiles in rows. The arithmetic, with W the width offered, n looks, a gap g of 16 between tiles:
///   a tile is (W − (c − 1)·g) / c wide for c columns;
///   c = n (all in one row) when that tile is at least 120, i.e. W ≥ n·120 + (n − 1)·16 = 528 for four;
///   else c = 2, two by two.
/// Mac Settings: W = 4·136 + 3·16 = 592 (the window 640 less 24 each side) → 4 tiles of 136.
/// iPhone 393 wide, 20 a side: W = 353 → 2 columns of (353 − 16) / 2 = 168.5; iPhone SE, 375: W = 335 → 159.5.
/// A row is as tall as its tallest tile (a name that wraps at a large text size), rows 20 apart. At the accessibility
/// text sizes, one tile a row, the full width.
struct TileGrid: Layout {
  var oneColumn = false
  var gap: CGFloat = 16
  var rowGap: CGFloat = 20
  var minTile: CGFloat = 120
  static let macTile: CGFloat = 136

  func columns(_ width: CGFloat, _ n: Int) -> Int {
    if oneColumn { return 1 }
    guard n > 2 else { return max(n, 1) }
    return width >= CGFloat(n) * minTile + CGFloat(n - 1) * gap ? n : 2
  }
  func tileWidth(_ width: CGFloat, _ c: Int) -> CGFloat { (width - CGFloat(c - 1) * gap) / CGFloat(c) }
  static func width(for n: Int) -> CGFloat { CGFloat(n) * macTile + CGFloat(max(n - 1, 0)) * 16 }

  func rows(_ width: CGFloat, _ views: Subviews) -> (c: Int, w: CGFloat, heights: [CGFloat]) {
    let c = columns(width, views.count), w = tileWidth(width, c)
    var heights: [CGFloat] = []
    for start in stride(from: 0, to: views.count, by: c) {
      let row = views[start..<min(start + c, views.count)]
      heights.append(row.map { $0.sizeThatFits(ProposedViewSize(width: w, height: nil)).height }.max() ?? 0)
    }
    return (c, w, heights)
  }

  func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
    let width = proposal.width ?? TileGrid.width(for: subviews.count)
    let r = rows(width, subviews)
    return CGSize(width: width, height: r.heights.reduce(0, +) + CGFloat(max(r.heights.count - 1, 0)) * rowGap)
  }

  func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
    let r = rows(bounds.width, subviews)
    var y = bounds.minY
    for (n, v) in subviews.enumerated() {
      let col = n % r.c, row = n / r.c
      if col == 0 && row > 0 { y += r.heights[row - 1] + rowGap }
      v.place(at: CGPoint(x: bounds.minX + CGFloat(col) * (r.w + gap), y: y), anchor: .topLeading, proposal: ProposedViewSize(width: r.w, height: r.heights[row]))
    }
  }
}

/// A small picture of the app in the look of the environment: the page, the rail with a project (its type's icon in
/// this look) and two more, a page's title, two lines of text and the accent's button. Sizes are fractions of the
/// tile's width, so it reads the same at 136 and at 168.
struct LookMiniature: View {
  @Environment(\.look) var look
  var body: some View {
    GeometryReader { g in
      let w = g.size.width, h = g.size.height
      let rail = w * 0.3, pad = w * 0.07, bar = max(w * 0.028, 3)
      ZStack(alignment: .topLeading) {
        look.background
        // the rail
        VStack(alignment: .leading, spacing: h * 0.07) {
          HStack(spacing: w * 0.03) {
            WIcon(kind: .type("researcher"), size: w * 0.1).foregroundStyle(look.soft)
            Capsule().fill(look.ink.opacity(0.85)).frame(width: rail * 0.34, height: bar)
          }
          Capsule().fill(look.soft.opacity(0.6)).frame(width: rail * 0.6, height: bar)
          Capsule().fill(look.soft.opacity(0.6)).frame(width: rail * 0.48, height: bar)
        }
        .padding(.leading, w * 0.05).padding(.top, h * 0.12)
        .frame(width: rail, height: h, alignment: .topLeading)
        .background(look.pane)
        .overlay(alignment: .trailing) { Rectangle().fill(look.rule).frame(width: 1) }
        // the page: a title, two lines, the button
        VStack(alignment: .leading, spacing: 0) {
          Capsule().fill(look.ink).frame(width: (w - rail) * 0.5, height: bar * 1.7).padding(.bottom, h * 0.1)
          Capsule().fill(look.soft).frame(width: (w - rail) * 0.72, height: bar).padding(.bottom, h * 0.06)
          Capsule().fill(look.soft).frame(width: (w - rail) * 0.55, height: bar)
          Spacer(minLength: 0)
          RoundedRectangle(cornerRadius: max(w * 0.02, 2)).fill(look.accent).frame(width: (w - rail) * 0.36, height: h * 0.14)
        }
        .padding(.leading, rail + pad).padding(.top, h * 0.14).padding(.bottom, h * 0.14)
        .frame(width: w, height: h, alignment: .topLeading)
      }
    }
    .accessibilityHidden(true)
  }
}

/// The section as a whole: its heading and the tiles. On the Mac it is the Settings window; on the iPhone a sheet.
struct LookSettings: View {
  @Environment(\.look) var look
  var done: (() -> Void)? = nil
  var body: some View {
    #if os(macOS)
    section.padding(24).frame(width: TileGrid.width(for: Look.names.count) + 48).background(look.background)
    #else
    ScrollView { section.padding(.horizontal, 20).padding(.vertical, 16) }.background(look.background)
    #endif
  }
  var section: some View {
      VStack(alignment: .leading, spacing: 24) {
        HStack(alignment: .firstTextBaseline) {
          Text("Look").font(WFont.sans(Size.heading + 5, .semibold)).foregroundStyle(look.ink).accessibilityAddTraits(.isHeader)
          Spacer()
          if let done { Button("Done", action: done).font(WFont.sans(Size.body, .semibold)).buttonStyle(.plain).foregroundStyle(look.accent).frame(minHeight: 44) }
        }
        LookChooser()
      }
  }
}
