import XCTest

/// Takes newsletters through the app with a finger, on the Workshop check/stage.mjs starts (a project waiting at each
/// step): approve the schedule and the sources, read and approve the format, use a design, see the draft, read the
/// edition. tools/flows-on-mini.sh runs it, beside Conversation.swift. Added Dec 21, 2026, when the format's card in the apps had its buttons
/// and not the format: the launch check never opens a newsletter.
final class Reporter: XCTestCase {
  let env = ProcessInfo.processInfo.environment
  let app = XCUIApplication(bundleIdentifier: "cx.ola.workshop")

  func shot(_ name: String) {
    let png = XCUIScreen.main.screenshot().pngRepresentation
    try? png.write(to: URL(fileURLWithPath: env["WORKSHOP_OUT"] ?? NSTemporaryDirectory()).appendingPathComponent("reporter-\(name).png"))
  }
  // any element: a decided card is a button that opens, not a text
  func says(_ words: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }
  func see(_ words: String, _ why: String, _ timeout: TimeInterval = 12) { XCTAssertTrue(says(words).waitForExistence(timeout: timeout), why) }
  func press(_ name: String, last: Bool = false) {
    let all = app.buttons.matching(NSPredicate(format: "label == %@", name))
    guard all.firstMatch.waitForExistence(timeout: 12) else { XCTFail("no button \(name)"); return }
    (last ? all.element(boundBy: all.count - 1) : all.firstMatch).tap()
  }
  func open(_ name: String) { press(name); XCTAssertTrue(app.buttons["Projects"].waitForExistence(timeout: 10), "\(name) did not open"); sleep(2) }
  func back() { app.buttons["Projects"].firstMatch.tap(); XCTAssertTrue(app.buttons["Tide pools"].waitForExistence(timeout: 8), "the way back did not reach the list"); sleep(1) }

  func launch() {
    continueAfterFailure = true
    app.launchArguments = ["-WorkshopBase", env["WORKSHOP_BASE"] ?? "http://localhost:4811", "-WorkshopNoOpening", "1",
                           "-WorkshopEmail", env["WORKSHOP_EMAIL"] ?? "", "-WorkshopPassword", env["WORKSHOP_PASSWORD"] ?? ""]
    app.launch()
    XCTAssertTrue(app.buttons["Tide pools"].waitForExistence(timeout: 40), "the list never came")
  }

  func testNewsletter() {
    launch()

    open("Schedule and sources waiting")
    see("Step 2 of 7", "the bar does not say which step it is at")
    press("Exact search"); see("cognition OR thinking", "the source does not show its exact search")
    see("Each edition is emailed to you at", "the schedule does not say where it goes")
    says("Step 2 of 7").tap()
    XCTAssertTrue(app.webViews.firstMatch.waitForExistence(timeout: 10), "the step under the name does not open its page"); sleep(3); shot("0-step-opened")
    app.navigationBars.buttons.firstMatch.tap(); sleep(1)
    press("Approve"); see("Approved.", "the schedule did not fold after Approve"); shot("1-schedule-approved")
    press("Approve 2"); see("2 sources. Approved.", "the sources did not fold after Approve"); sleep(2); shot("2-sources-approved")
    back()

    open("Format waiting")
    let cards = app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH %@", "Three to five stories"))
    XCTAssertTrue(cards.firstMatch.waitForExistence(timeout: 10), "the format's card does not show the format"); shot("3-format")
    press("Approve"); see("The format. Approved.", "the format did not fold after Approve"); sleep(2); shot("4-format-approved")
    back()

    open("The Harbour Letter"); sleep(6); shot("5-designs")
    press("Use Picked"); see("Picked. Chosen.", "the choice does not show", 25); sleep(6); shot("6-design-chosen")
    back()
  }

  func testDraft() {
    launch()
    open("First Light")
    see("Next edition", "the bar does not say when the next edition comes")
    see("It goes out at 7:00", "the draft does not say when it goes out"); sleep(6); shot("7-draft")
    // the thumbs work where the draft stands
    let down = app.webViews.links.matching(NSPredicate(format: "label CONTAINS %@", "Thumbs down")).firstMatch
    XCTAssertTrue(down.waitForExistence(timeout: 10), "the draft in the conversation has no thumbs")
    // into what the newsletter's frame shows, which ends above its button: a link further down counts as hittable all the
    // same, and a tap on it lands on the box to write in
    let end = app.buttons["Read edition 1"].firstMatch
    for _ in 0..<6 where down.frame.maxY > end.frame.minY - 60 { app.webViews.firstMatch.swipeUp(velocity: .slow); sleep(1) }
    down.tap(); see("What was wrong?", "a thumbs down in the conversation was not saved")
    // the question comes under the thumbs, below what the newsletter's frame shows: scrolled to first
    app.webViews.firstMatch.swipeUp(velocity: .slow); sleep(1); shot("7-voted")
    press("Off topic"); see("Off topic. Saved.", "the reason was not saved"); shot("7-reason")
    // past the newsletter's end, and its top, the conversation scrolls on
    let read = app.buttons["Read edition 1"].firstMatch
    app.swipeUp(); sleep(1)
    for _ in 0..<4 { app.webViews.firstMatch.swipeDown() }
    sleep(1); shot("7-at-top"); let was = read.frame.minY
    app.webViews.firstMatch.swipeDown(); sleep(1); shot("7-scrolled-past")
    print("the draft's button was at \(was), is at \(read.frame.minY)")
    XCTAssertTrue(!read.isHittable || read.frame.minY > was + 20, "a finger on the newsletter's top does not move the conversation")
    for _ in 0..<6 { app.swipeUp() }
    press("Read edition 1", last: true); sleep(6); shot("8-edition")
  }
}
