import XCTest

/// Uses the installed app the way Bart did when builds 6 to 8 froze (Dec 18: "I launched and typed. And moved around.
/// Then I quit the app and restarted it, and now it's back in the frozen state"): open a project, type, go back, quit,
/// start again, and the list must still answer a finger. tools/launch-check.sh runs it.
///   TEST_RUNNER_WORKSHOP_BASE   the Workshop to talk to (a local one)
///   TEST_RUNNER_WORKSHOP_OUT    a folder for the pictures
///   TEST_RUNNER_WORKSHOP_EMAIL, TEST_RUNNER_WORKSHOP_PASSWORD   the made-up account, to sign in with when signed out
final class Taps: XCTestCase {
  let env = ProcessInfo.processInfo.environment

  func shot(_ name: String) {
    let png = XCUIScreen.main.screenshot().pngRepresentation
    try? png.write(to: URL(fileURLWithPath: env["WORKSHOP_OUT"] ?? NSTemporaryDirectory()).appendingPathComponent("tap-\(name).png"))
  }

  func open(_ app: XCUIApplication, _ name: String) -> Bool {
    let row = app.buttons[name]
    guard row.waitForExistence(timeout: 10) else { XCTFail("\(name) is not in the list"); return false }
    row.tap()
    let back = app.buttons["Projects"]
    let ok = back.waitForExistence(timeout: 8) && wait(back, hittable: true)
    XCTAssertTrue(ok, "a tap on \(name) did not open it")
    if !ok { print("TAPS-TREE-BEGIN \(name)\n" + app.debugDescription + "\nTAPS-TREE-END") }
    return ok
  }

  func testUseQuitRestart() {
    continueAfterFailure = true
    let app = XCUIApplication(bundleIdentifier: "cx.ola.workshop")
    app.launchArguments = ["-WorkshopBase", env["WORKSHOP_BASE"] ?? "http://localhost:4817"]
    app.launch()
    // signed out (a fresh install): sign in on the app's own page, as a person does
    let email = app.textFields.firstMatch
    if !app.buttons["Bird songs"].waitForExistence(timeout: 6), email.exists, let who = env["WORKSHOP_EMAIL"], let pw = env["WORKSHOP_PASSWORD"] {
      email.tap(); email.typeText(who)
      let secret = app.secureTextFields.firstMatch
      secret.tap(); secret.typeText(pw + "\n")
    }
    // use it: open a project, type, go back, open another, go back
    if open(app, "Bird songs") {
      let box = app.descendants(matching: .any).matching(NSPredicate(format: "placeholderValue == %@", "Write to me")).firstMatch
      if box.waitForExistence(timeout: 5) { box.tap(); sleep(1); app.typeText("hello there") } else { XCTFail("no box to write in") }
      shot("1-typed")
      app.buttons["Projects"].tap()
      XCTAssertTrue(wait(app.buttons["Tide pools"], hittable: true), "the way back did not reach the list")
    }
    if open(app, "Sleep and screens") { app.buttons["Projects"].tap(); _ = wait(app.buttons["Tide pools"], hittable: true) }
    shot("2-used")
    // quit and start again, then touch it; once without the opening (to tell the two apart), once as a person gets it
    for (n, extra) in [["-WorkshopNoOpening", "1"], []].enumerated() {
      // a person leaves the app for the home screen before it is closed, which is when the sign-in is written down
      XCUIDevice.shared.press(.home); sleep(8)
      app.terminate()
      app.launchArguments = ["-WorkshopBase", env["WORKSHOP_BASE"] ?? "http://localhost:4817"] + extra
      app.launch()
      let listed = app.buttons["Tide pools"].waitForExistence(timeout: 10)
      XCTAssertTrue(listed, "after restart \(n) the list never came")
      sleep(4)
      shot("3-restarted-\(n)")
      let ok = listed && open(app, n == 0 ? "Bird songs" : "Tide pools")
      shot("4-opened-after-restart-\(n)")
      print("TAPS restart \(n) \(extra.isEmpty ? "with the opening" : "no opening"): list=\(listed) opened=\(ok)")
      if ok {
        app.buttons["Projects"].tap()
        XCTAssertTrue(wait(app.buttons["Bird songs"], hittable: true), "after restart \(n) the way back did not reach the list")
      }
    }
  }

  func wait(_ e: XCUIElement, hittable: Bool, timeout: TimeInterval = 8) -> Bool {
    let until = Date().addingTimeInterval(timeout)
    while Date() < until { if e.exists && e.isHittable == hittable { return true }; usleep(100_000) }
    return false
  }
}
