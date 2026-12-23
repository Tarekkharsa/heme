import Foundation

/// The kernel's own thread. A dispatch queue would do for the order, but its threads have half a
/// megabyte of stack, and the kernel's calls go deep.
final class KernelThread {
    private var loop: CFRunLoop!
    private var thread: Thread!

    init() {
        let ready = DispatchSemaphore(value: 0)
        thread = Thread { [unowned self] in
            self.loop = CFRunLoopGetCurrent()
            // A run loop without a source ends at once.
            var nothing = CFRunLoopSourceContext()
            nothing.perform = { _ in }
            CFRunLoopAddSource(self.loop, CFRunLoopSourceCreate(nil, 0, &nothing), .defaultMode)
            ready.signal()
            while !Thread.current.isCancelled { autoreleasepool { _ = CFRunLoopRunInMode(.defaultMode, 1e9, true) } }
        }
        thread.name = "kernel"
        thread.stackSize = 8 << 20
        thread.qualityOfService = .userInteractive
        thread.start()
        ready.wait()
    }

    /// In the order they were posted, one at a time.
    func post(_ work: @escaping () -> Void) {
        CFRunLoopPerformBlock(loop, CFRunLoopMode.defaultMode.rawValue, work)
        CFRunLoopWakeUp(loop)
    }

    /// Waits for `work`. Not to be called on the kernel's thread itself.
    @discardableResult
    func wait(_ seconds: Double = 5, _ work: @escaping () -> Void) -> Bool {
        let done = DispatchSemaphore(value: 0)
        post { work(); done.signal() }
        return done.wait(timeout: .now() + seconds) == .success
    }

    func end() { post { [thread] in thread?.cancel(); CFRunLoopStop(CFRunLoopGetCurrent()) } }
}
