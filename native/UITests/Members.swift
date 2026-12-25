import XCTest

/// People and addresses, with a finger, on the Workshop check/stage.mjs starts: an owner gives a project to a member and
/// then leaves it, on the site's Settings page in the app (its "are you sure" is a question in the page: until Dec 24, 2026
/// the app dropped it, and Transfer, Leave and Remove did nothing); a Builder project's Versions, Downloads and Website; and
/// an invitation opened from an email, accepted in the browser. tools/flows-on-mini.sh runs it.
final class Members: XCTestCase {
  let env = ProcessInfo.processInfo.environment
  let app = XCUIApplication(bundleIdentifier: "cx.ola.workshop")

  func shot(_ name: String) {
    let png = XCUIScreen.main.screenshot().pngRepresentation
    try? png.write(to: URL(fileURLWithPath: env["WORKSHOP_OUT"] ?? NSTemporaryDirectory()).appendingPathComponent("members-\(name).png"))
  }
  func says(_ words: String, in a: XCUIApplication? = nil) -> XCUIElement { (a ?? app).descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS %@", words)).firstMatch }
  func see(_ words: String, _ why: String, _ timeout: TimeInterval = 12) { XCTAssertTrue(says(words).waitForExistence(timeout: timeout), why) }
  func open(_ name: String) { app.buttons[name].firstMatch.tap(); XCTAssertTrue(app.buttons["Projects"].waitForExistence(timeout: 10), "\(name) did not open"); sleep(2) }
  func back() { app.buttons["Projects"].firstMatch.tap(); XCTAssertTrue(app.buttons["Tide pools"].waitForExistence(timeout: 8), "the way back did not reach the list"); sleep(1) }
  /// a project's row in the list; one that is someone else's has their name after its own
  func row(_ name: String) -> XCUIElement { app.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", name)).firstMatch }
  /// one of the project's pages, from the "..." menu
  func page(_ name: String) {
    app.buttons["More"].firstMatch.tap()
    let item = app.buttons[name].firstMatch
    guard item.waitForExistence(timeout: 5) else { XCTFail("no \(name) in the menu"); return }
    item.tap(); sleep(3)
  }
  /// a button on the page that is open, scrolled to
  func onPage(_ name: String, last: Bool = false) -> XCUIElement {
    let all = app.webViews.buttons.matching(NSPredicate(format: "label == %@", name))
    XCTAssertTrue(all.firstMatch.waitForExistence(timeout: 25), "no \(name) on the page")
    let b = last ? all.element(boundBy: all.count - 1) : all.firstMatch
    for _ in 0..<8 where !b.isHittable { app.webViews.firstMatch.swipeUp(velocity: .slow) }
    return b
  }

  func testMembers() {
    continueAfterFailure = true
    app.launchArguments = ["-WorkshopBase", env["WORKSHOP_BASE"] ?? "http://localhost:4811", "-WorkshopNoOpening", "1",
                           "-WorkshopEmail", env["WORKSHOP_EMAIL"] ?? "", "-WorkshopPassword", env["WORKSHOP_PASSWORD"] ?? ""]
    app.launch()
    XCTAssertTrue(app.buttons["Harbour ledger"].waitForExistence(timeout: 40), "the list never came")

    // the owner gives it to a member: first not after all, then yes
    open("Harbour ledger"); page("Settings"); shot("1-settings")
    onPage("Transfer ownership").tap(); see("Transfer Harbour ledger?", "nothing asks before the transfer"); sleep(1); shot("2-asks")
    app.webViews.buttons["Cancel"].firstMatch.tap(); sleep(1)
    XCTAssertFalse(says("Transfer Harbour ledger?").exists, "the question stays after Cancel")
    onPage("Transfer ownership").tap(); sleep(1)
    onPage("Transfer ownership", last: true).tap()
    see("Ada Cole owns the project now. You are a member.", "the project was not given away"); sleep(2); shot("3-given")
    // the app goes on with the project at its new address
    page("Library"); XCTAssertFalse(says("This is not there any more").exists, "the app lost the project"); shot("4-library")
    page("Conversation"); see("What did the harbour pay", "the conversation is gone"); shot("5-conversation")
    // and leaves it, as any member does
    page("Settings"); onPage("Leave").tap(); see("Leave Harbour ledger?", "nothing asks before leaving"); sleep(1); shot("6-asks-leave")
    onPage("Leave", last: true).tap()
    XCTAssertTrue(app.buttons["New project"].waitForExistence(timeout: 12), "leaving does not lead to the list"); sleep(2); shot("7-left")
    XCTAssertFalse(row("Harbour ledger").exists, "a project that was left is still in the list")

    // a Builder project's pages
    open("Score reader"); page("Versions"); see("Version", "no versions"); shot("8-versions")
    page("Downloads")
    let file = app.webViews.links.matching(NSPredicate(format: "label CONTAINS %@", "scores.csv")).firstMatch
    XCTAssertTrue(file.waitForExistence(timeout: 10), "no download"); shot("9-downloads"); file.tap()
    XCTAssertTrue(app.otherElements["ActivityListView"].waitForExistence(timeout: 10), "the download was not saved"); sleep(1); shot("10-saved")
    let shut = app.buttons["Close"].firstMatch
    if shut.exists { shut.tap() } else { app.swipeDown(velocity: .fast) }
    sleep(1); app.buttons["More"].firstMatch.tap(); sleep(1); shot("11-menu"); app.buttons["Website"].firstMatch.tap()
    let safari = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari")
    XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 15), "the website did not open in the browser"); sleep(2); shot("12-website")
    app.activate(); sleep(1); back()

    // a page a Builder project published: the step in the conversation, and Website, which opens it in the browser
    safari.terminate(); open("Tide clock"); see("Published", "the conversation does not say it was published"); shot("12a-published")
    app.buttons["More"].firstMatch.tap(); sleep(1); app.buttons["Website"].firstMatch.tap()
    XCTAssertTrue(safari.wait(for: .runningForeground, timeout: 15), "the published page did not open in the browser"); sleep(2); shot("12b-page")
    app.activate(); sleep(1); page("Settings"); see("Take it down", "Settings does not show the page"); shot("12c-settings"); back()

    // the person's menu has no teams
    app.buttons["Bea Dale"].firstMatch.tap(); XCTAssertTrue(app.buttons["Account"].waitForExistence(timeout: 5), "no menu behind the person")
    XCTAssertFalse(app.buttons["Teams"].exists, "Teams is still in the menu"); shot("13-person")
    app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.15)).tap(); sleep(1)

    // an invitation's link from an email opens in the browser; once it is accepted there, the project is in the app's list
    guard let join = env["WORKSHOP_JOIN"].flatMap(URL.init(string:)) else { XCTFail("no invitation to open"); return }
    XCTAssertFalse(row("Night ferry").exists, "in the list before the invitation is accepted")
    XCUIDevice.shared.system.open(join)
    let go = safari.webViews.links.matching(NSPredicate(format: "label BEGINSWITH %@", "Sign in to join")).firstMatch
    XCTAssertTrue(go.waitForExistence(timeout: 20), "the invitation did not open"); shot("14-invitation"); go.tap()
    let email = safari.webViews.textFields.firstMatch
    guard email.waitForExistence(timeout: 25) else { XCTFail("no sign-in page"); shot("14-no-sign-in"); return }
    email.tap(); email.typeText(env["WORKSHOP_EMAIL"] ?? "")
    let secret = safari.webViews.secureTextFields.firstMatch
    secret.tap(); secret.typeText((env["WORKSHOP_PASSWORD"] ?? "") + "\n")
    let later = safari.buttons["Not Now"].firstMatch
    if later.waitForExistence(timeout: 4) { later.tap() }
    let yes = safari.webViews.buttons["Join project"].firstMatch
    XCTAssertTrue(yes.waitForExistence(timeout: 10), "nothing to join with"); yes.tap(); sleep(2); shot("15-joined")
    app.activate()
    XCTAssertTrue(row("Night ferry").waitForExistence(timeout: 15), "a project joined in the browser is not in the app's list"); shot("16-in-the-list")
  }
}
