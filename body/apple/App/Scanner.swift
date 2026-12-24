#if os(iOS)
import AVFoundation
import SwiftUI

/// Reads an invitation from the picture another device shows.
struct Scanning: ViewModifier {
    @ObservedObject var front = Front.shared
    @State private var found: String?

    func body(content: Content) -> some View {
        content.sheet(isPresented: $front.scanning, onDismiss: { if let f = found { found = nil; front.offer(f, outside: false) } }) {
            Scanner { found = $0; front.scanning = false }
                .ignoresSafeArea()
                .overlay(alignment: .bottom) { Text("Point the camera at an invitation").padding().background(.regularMaterial, in: Capsule()).padding(.bottom, 40) }
        }
    }
}

private struct Scanner: UIViewControllerRepresentable {
    let found: (String) -> Void
    func makeUIViewController(context: Context) -> Eye { Eye(found) }
    func updateUIViewController(_ v: Eye, context: Context) {}

    final class Eye: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        private let found: (String) -> Void
        private let camera = AVCaptureSession(), queue = DispatchQueue(label: "camera")
        private var picture: AVCaptureVideoPreviewLayer?, done = false

        init(_ found: @escaping (String) -> Void) { self.found = found; super.init(nibName: nil, bundle: nil) }
        required init?(coder: NSCoder) { nil }

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            AVCaptureDevice.requestAccess(for: .video) { [weak self] allowed in
                DispatchQueue.main.async { if allowed { self?.start() } else { self?.say("Heme may not use the camera. Allow it in Settings.") } }
            }
        }
        private func start() {
            let out = AVCaptureMetadataOutput()
            guard let d = AVCaptureDevice.default(for: .video), let i = try? AVCaptureDeviceInput(device: d), camera.canAddInput(i), camera.canAddOutput(out) else { return say("There is no camera here.") }
            camera.addInput(i)
            camera.addOutput(out)
            out.setMetadataObjectsDelegate(self, queue: .main)
            out.metadataObjectTypes = [.qr]
            let p = AVCaptureVideoPreviewLayer(session: camera)
            p.videoGravity = .resizeAspectFill
            p.frame = view.bounds
            view.layer.addSublayer(p)
            picture = p
            queue.async { [camera] in camera.startRunning() }
        }
        private func say(_ why: String) {
            let l = UILabel(frame: view.bounds.insetBy(dx: 24, dy: 0))
            l.text = why; l.textColor = .white; l.numberOfLines = 0; l.textAlignment = .center
            l.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            view.addSubview(l)
        }
        override func viewDidLayoutSubviews() { super.viewDidLayoutSubviews(); picture?.frame = view.bounds }
        override func viewDidDisappear(_ animated: Bool) { super.viewDidDisappear(animated); queue.async { [camera] in camera.stopRunning() } }
        func metadataOutput(_ o: AVCaptureMetadataOutput, didOutput all: [AVMetadataObject], from c: AVCaptureConnection) {
            guard !done, let s = all.lazy.compactMap({ ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }).first(where: { Invitation($0) != nil }) else { return }
            done = true
            found(s)
        }
    }
}
#endif
