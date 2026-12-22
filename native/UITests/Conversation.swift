import XCTest

/// A Researcher's conversation with a finger, on the Workshop check/stage.mjs starts: an older ask still open and the line
/// that goes to it, every kind of output, a spreadsheet saved from the conversation, a collection that ends while the
/// conversation is open, a plan proposed in it, and the single parts under a new project. tools/flows-on-mini.sh runs it.
final class Conversation: XCTestCase {
  let env = ProcessInfo.processInfo.environment
  let app = XCUIApplication(bundleIdentifier: "cx.ola.workshop")

  func shot(_ name: String) {
    let png = XCUIScreen.main.screenshot().pngRepresentation
    try? png.write(to: URL(fileURLWithPath: env["WORKSHOP_OUT"] ?? NSTemporaryDirectory()).appendingPathComponent("conversation-\(name).png"))
  }
  func says(_ words: String) -> XCUIElement { app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }
  func see(_ words: String, _ why: String, _ timeout: TimeInterval = 12) { XCTAssertTrue(says(words).waitForExistence(timeout: timeout), why) }
  func press(_ name: String) {
    let b = app.buttons.matching(NSPredicate(format: "label CONTAINS %@", name)).firstMatch
    guard b.waitForExistence(timeout: 12) else { XCTFail("no button \(name)"); return }
    b.tap()
  }
  func open(_ name: String) { app.buttons[name].firstMatch.tap(); XCTAssertTrue(app.buttons["Projects"].waitForExistence(timeout: 10), "\(name) did not open"); sleep(3) }
  func back() { app.buttons["Projects"].firstMatch.tap(); XCTAssertTrue(app.buttons["Tide pools"].waitForExistence(timeout: 8), "the way back did not reach the list"); sleep(1) }
  func say(_ words: String) {
    let box = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == %@", "Write to me")).firstMatch
    guard box.waitForExistence(timeout: 8) else { XCTFail("no box to write in"); return }
    box.tap(); app.typeText(words); app.buttons["Send"].tap()
  }

  func testConversation() {
    continueAfterFailure = true
    app.launchArguments = ["-WorkshopBase", env["WORKSHOP_BASE"] ?? "http://localhost:4811", "-WorkshopNoOpening", "1",
                           "-WorkshopEmail", env["WORKSHOP_EMAIL"] ?? "", "-WorkshopPassword", env["WORKSHOP_PASSWORD"] ?? ""]
    app.launch()
    XCTAssertTrue(app.buttons["Tide pools"].waitForExistence(timeout: 40), "the list never came")

    // a job that ends while the conversation is open: its report comes without leaving
    open("Quay records")
    say("collect 1")
    see("The collection ended.", "the report of a job that ended did not come to the open conversation", 45); shot("1-report")
    say("write a plan"); see("Proposed plan", "the plan did not come to the open conversation", 15); sleep(1); shot("2-plan")
    back()

    open("Harbour wages")
    shot("3-end")
    see("points of comparison", "the comparison is a plain table")
    let excel = app.buttons["Download as Excel"].firstMatch
    XCTAssertTrue(excel.waitForExistence(timeout: 5), "no Download as Excel")
    for n in 0..<8 where !excel.isHittable { app.swipeDown(velocity: .slow); if n % 2 == 1 { shot("4-up-\(n)") } }
    excel.tap(); XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10), "the spreadsheet was not saved"); sleep(1); shot("5-excel")
    let shut = app.buttons["Close"].firstMatch
    if shut.exists { shut.tap() } else { app.swipeDown(velocity: .fast) }
    sleep(1)
    for n in 0..<3 { app.swipeDown(velocity: .slow); shot("6-up-\(n)") }
    press("Waiting for you: 2 sources"); sleep(2); shot("7-ask")
    XCTAssertTrue(says("Quay wage books").isHittable, "the line above the box did not go to the open ask")
    back()

    app.buttons["New project"].firstMatch.tap(); sleep(1)
    XCTAssertFalse(app.buttons.matching(NSPredicate(format: "label CONTAINS %@", "Document coding")).firstMatch.exists, "the parts stand among the types")
    press("Advanced project options"); see("Document coding", "the parts do not open"); app.swipeUp(); shot("8-parts")
  }
}
