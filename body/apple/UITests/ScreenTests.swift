import XCTest

/// Presses the real thing: the app as a person gets it, with an empty ledger of its own.
final class ScreenTests: XCTestCase {
    private var app: XCUIApplication!
    private var screen: XCUIElement { app.descendants(matching: .any)["screen"].firstMatch }
    private var text: String { screen.value as? String ?? "" }

    override func setUp() {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launchArguments = ["-HemeFolder", "test-\(UUID().uuidString)", "-HemeText", "YES"]
    }
    /// A minute, as a rented Mac draws an iPad so slowly that twenty seconds weren't enough. It ends when it is done.
    private func until(_ what: String, within seconds: Double = 60, _ yes: () -> Bool) {
        let end = Date() + seconds
        while Date() < end { if yes() { return }; RunLoop.current.run(until: Date() + 0.2) }
        shot("failed")
        XCTFail("waited \(seconds) s for: \(what). The app says: \(screen.label). The screen says:\n\(text)")
    }
    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name; a.lifetime = .keepAlways
        add(a)
    }
    private func start() {
        app.launch()
        XCTAssertTrue(screen.waitForExistence(timeout: 60))
        until("the kernel's first picture", within: 60) { !text.isEmpty }
        Thread.sleep(forTimeInterval: 1)
    }

    func testPerson() {
        start()
        shot("1 first start")
        #if os(iOS)
        screen.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.5)).press(forDuration: 0) // wakes the finger's part of the glass
        app.buttons["keyboard"].tap()
        until("the keyboard") { app.keyboards.firstMatch.exists }
        // A new phone first explains its keyboard.
        if app.buttons["Continue"].waitForExistence(timeout: 3) { app.buttons["Continue"].tap() }
        app.buttons["esc"].tap()
        app.keyboards.buttons["Return"].tap()
        // A simulator made a minute ago still moves its keyboards in, and then takes the one on the screen away. The
        // button brings it back, as it does for a person; the first press may only tell the app that it is gone.
        for _ in 1 ... 3 where !app.keyboards.keys["p"].waitForExistence(timeout: 5) { app.buttons["keyboard"].tap() }
        for letter in ["p", "e", "a", "r", "l"] { app.keyboards.keys[letter].tap() }
        #elseif os(macOS)
        // To the screen and not to the app: for that all of the app is looked up, its menus too, and
        // the Apple menu then waits for the system's icons. On one of GitHub's Macs those never came.
        screen.typeKey(.escape, modifierFlags: [])
        screen.typeKey(.F3, modifierFlags: [])
        screen.typeText("pearl")
        #endif
        #if !os(watchOS)
        until("what was typed") { text.contains("pearl") }
        shot("2 typed")
        #endif

        let before = text
        #if os(iOS)
        app.buttons["keyboard"].tap()
        #endif
        #if os(watchOS)
        // One of the ideas in the middle: the strip at the top is the system's, and its simulator loses taps there.
        let name = screen.coordinate(withNormalizedOffset: CGVector(dx: 0.35, dy: 0.45))
        #else
        let name = screen.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 24, dy: 10))
        #endif
        #if os(macOS)
        name.click() // a tap is no click there, and nothing hears it
        #else
        name.tap()
        #endif
        // The simulator of a watch now and then brings the app no touches at all until it is opened again. The app
        // counts them, so a touch that came and did nothing still fails.
        #if os(watchOS)
        for n in 1 ... 2 {
            let end = Date() + 15
            while text == before && Date() < end { RunLoop.current.run(until: Date() + 0.2) }
            if text == before && screen.label.hasPrefix("0 touches") { print("HEME tap \(n) never came: \(screen.label)"); app.terminate(); start(); name.tap() }
        }
        #endif
        until("a different screen after a tap") { text != before }
        shot("3 tapped")

        app.terminate()
        start()
        shot("4 started again")
    }

    #if os(iOS)
    func testKeyboardOpensOnlyForText() {
        start()
        screen.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        Thread.sleep(forTimeInterval: 2)
        XCTAssertFalse(app.keyboards.firstMatch.exists)
        // The prompt is just above the row of buttons.
        let up = app.buttons["keyboard"].frame.minY - screen.frame.minY - 35
        screen.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 60, dy: up)).tap()
        until("the keyboard") { app.keyboards.firstMatch.exists }
    }
    func testInvitationIsAskedAbout() {
        start()
        app.open(URL(string: "heme://127.0.0.1:9/#144GJ289-144GJ289-144GJ289-144GJ289-144GJ289-144GJ289-144MSA0H")!)
        // Heme asks, once and in its own words, and no alert of the app stands before it.
        until("Heme's question") { text.contains("join this circle?") && text.contains("Another app sent") }
        XCTAssertFalse(app.alerts.firstMatch.exists)
        shot("5 invitation")
    }
    func testSideways() {
        XCUIDevice.shared.orientation = .landscapeLeft
        defer { XCUIDevice.shared.orientation = .portrait }
        start()
        shot("6 sideways")
    }
    #endif
}
