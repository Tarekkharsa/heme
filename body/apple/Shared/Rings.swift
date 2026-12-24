import Foundation
import UserNotifications

/// What rings while Heme is closed. The kernel says ahead what is to come (docs/DESIGN.md, Rings), and
/// the system is given a notification for each, so it calls also when Heme doesn't run. NOBODY HAS RUN
/// THIS YET: it was written without a Mac.
final class Rings: NSObject, UNUserNotificationCenterDelegate {
    static let shared = Rings()
    private let center = UNUserNotificationCenter.current()
    private weak var host: KernelHost?
    private var asking = false

    /// Before the app has started, or a press that started it is lost.
    func follow(_ h: KernelHost) {
        host = h
        center.delegate = self
        h.rings = { [weak self] in self?.set($0) }
    }

    /// "words TITLE DONE LATER WHY NO", then a line "KEY AT WALL TEXT" for each, with tabs between them.
    private func set(_ list: String) {
        let lines = list.split(separator: "\n").map { $0.split(separator: "\t", omittingEmptySubsequences: false).map(String.init) }
        guard let words = lines.first, words.count >= 4 else { return }
        let all = lines.dropFirst().filter { $0.count >= 4 }
        // Only on an unlocked device, since the ledger can't be read on a locked one.
        center.setNotificationCategories([UNNotificationCategory(identifier: "ring", actions: [
            UNNotificationAction(identifier: "later", title: words[3], options: .authenticationRequired),
            UNNotificationAction(identifier: "done", title: words[2], options: .authenticationRequired),
        ], intentIdentifiers: []), UNNotificationCategory(identifier: "letter", actions: [
            UNNotificationAction(identifier: "done", title: words.count > 8 ? words[8] : "Read", options: .authenticationRequired),
        ], intentIdentifiers: [])])
        // What was answered, here or on another device, goes away.
        let there = Set(all.map { $0[0] + " " + $0[1] })
        center.getDeliveredNotifications { [center] old in center.removeDeliveredNotifications(withIdentifiers: old.map(\.request.identifier).filter { !there.contains($0) }) }
        center.removeAllPendingNotificationRequests()
        for l in all {
            guard let at = Double(l[1]), let wall = Double(l[2]), at / 1000 > Date().timeIntervalSince1970 else { continue }
            let c = UNMutableNotificationContent()
            c.title = words[1]; c.body = l[3]; c.sound = .default; c.categoryIdentifier = "ring"
            var when: UNNotificationTrigger = UNTimeIntervalNotificationTrigger(timeInterval: max(1, at / 1000 - Date().timeIntervalSince1970), repeats: false)
            if wall != 0 {
                // Nine in the morning stays nine through summer time and a journey.
                var utc = Calendar(identifier: .gregorian)
                utc.timeZone = TimeZone(identifier: "UTC")!
                when = UNCalendarNotificationTrigger(dateMatching: utc.dateComponents([.year, .month, .day, .hour, .minute], from: Date(timeIntervalSince1970: wall / 1000)), repeats: false)
            }
            center.add(UNNotificationRequest(identifier: l[0] + " " + l[1], content: c, trigger: when))
        }
        letters(all.filter { $0[0].hasPrefix("letter-") }, title: words.count > 9 ? words[9] : words[1])
        if !all.isEmpty { ask() }
    }

    /// A message from somebody: one notification each, at once and quietly, and "done" on it is read. Without a push service
    /// iOS lets Heme hear of a message only while it runs, so this is for one that came just before it was left.
    private func letters(_ all: [[String]], title: String) {
        var told = Set(UserDefaults.standard.stringArray(forKey: "letters told") ?? [])
        told.formIntersection(all.map { $0[0] })
        for l in all where !told.contains(l[0]) {
            told.insert(l[0])
            let c = UNMutableNotificationContent()
            c.title = title; c.body = l[3]; c.sound = .default; c.categoryIdentifier = "letter"; c.threadIdentifier = "letters"
            center.add(UNNotificationRequest(identifier: l[0] + " " + l[1], content: c, trigger: nil))
        }
        UserDefaults.standard.set(Array(told), forKey: "letters told")
    }

    /// Once, when there is something to ring for, and with a sentence that says why.
    private func ask() {
        center.getNotificationSettings { s in
            guard s.authorizationStatus == .notDetermined else { return }
            DispatchQueue.main.async { [self] in
                if asking { return }
                asking = true
                host?.rang("why")
                DispatchQueue.main.asyncAfter(deadline: .now() + 2.5) { [self] in
                    center.requestAuthorization(options: [.alert, .sound]) { [weak self] yes, _ in if !yes { self?.host?.rang("no") } }
                }
            }
        }
    }

    /// Heme is in front: the kernel shows its card and rings by itself.
    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification, withCompletionHandler done: @escaping (UNNotificationPresentationOptions) -> Void) { done([]) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler done: @escaping () -> Void) {
        guard ["done", "later"].contains(r.actionIdentifier), let host else { return done() } // a press on it only opens Heme
        host.rang(r.actionIdentifier + " " + r.notification.request.identifier) { DispatchQueue.main.async(execute: done) }
    }
}
