import Foundation
#if os(iOS)
import UIKit
#elseif os(watchOS)
import WatchKit
#else
import IOKit.ps
#endif

/// The battery as the kernel wants it: percent, and 0 for none, 1 for used, 2 for charging or full.
@MainActor
enum Battery {
    typealias Charge = (percent: UInt32, state: UInt32)
    private static var tell: ((Charge) -> Void)?, looked = Date.distantPast

    /// Says how it is now and whenever that changes. A watch has no such news: there `glance` is
    /// called while something else happens.
    static func follow(_ told: @escaping (Charge) -> Void) {
        tell = told
        #if os(iOS)
        UIDevice.current.isBatteryMonitoringEnabled = true
        for n in [UIDevice.batteryLevelDidChangeNotification, UIDevice.batteryStateDidChangeNotification] {
            NotificationCenter.default.addObserver(forName: n, object: nil, queue: .main) { _ in MainActor.assumeIsolated { look() } }
        }
        #elseif os(watchOS)
        WKInterfaceDevice.current().isBatteryMonitoringEnabled = true
        #else
        if let news = IOPSNotificationCreateRunLoopSource({ _ in MainActor.assumeIsolated { Battery.look() } }, nil)?.takeRetainedValue() {
            CFRunLoopAddSource(CFRunLoopGetMain(), news, .defaultMode)
        }
        #endif
        look()
    }
    static func glance() { if Date().timeIntervalSince(looked) > 60 { look() } }

    private static func look() {
        looked = Date()
        #if os(iOS)
        let d = UIDevice.current
        tell?(charge(d.batteryLevel, used: d.batteryState == .unknown ? nil : d.batteryState == .unplugged))
        #elseif os(watchOS)
        let d = WKInterfaceDevice.current()
        tell?(charge(d.batteryLevel, used: d.batteryState == .unknown ? nil : d.batteryState == .unplugged))
        #else
        tell?(inside())
        #endif
    }
    /// `level` is 0 to 1, or less than nothing when the system doesn't say.
    nonisolated static func charge(_ level: Float, used: Bool?) -> Charge {
        guard let used, level >= 0 else { return (0, 0) }
        return (UInt32((min(level, 1) * 100).rounded()), used ? 1 : 2)
    }
    #if os(macOS)
    private static func inside() -> Charge {
        guard let all = IOPSCopyPowerSourcesInfo()?.takeRetainedValue(), let list = IOPSCopyPowerSourcesList(all)?.takeRetainedValue() else { return (0, 0) }
        for one in list as [CFTypeRef] {
            guard let d = IOPSGetPowerSourceDescription(all, one)?.takeUnretainedValue() as? [String: Any], d[kIOPSTypeKey] as? String == kIOPSInternalBatteryType,
                let now = d[kIOPSCurrentCapacityKey] as? Int, let most = d[kIOPSMaxCapacityKey] as? Int, most > 0 else { continue }
            return charge(Float(now) / Float(most), used: d[kIOPSPowerSourceStateKey] as? String == kIOPSBatteryPowerValue)
        }
        return (0, 0)
    }
    #endif
}

/// How much the device suffers, 0 to 100, for the kernel's steward. It counts 70 and more as strained.
enum Strain {
    static func heat(_ s: ProcessInfo.ThermalState) -> UInt32 {
        switch s {
        case .nominal: return 0
        case .fair: return 40
        case .serious: return 75
        case .critical: return 95
        @unknown default: return 0
        }
    }
    static func memory(_ e: DispatchSource.MemoryPressureEvent) -> UInt32 { e.contains(.critical) ? 95 : e.contains(.warning) ? 75 : 0 }
}
