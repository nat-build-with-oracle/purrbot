import SwiftUI
#if !targetEnvironment(macCatalyst)
import VisionKit
#endif

// Pair a computer: scan the QR code purrbot shows (its Pair a phone page, or `purrbot pair`), or paste its link.
struct AddServer: View {
    @EnvironmentObject var store: ServerStore
    @Environment(\.dismiss) var dismiss
    @State private var link = ""
    @State private var error: String?
    var body: some View {
        NavigationStack {
            VStack(spacing: 16) {
                #if !targetEnvironment(macCatalyst)
                if DataScannerViewController.isSupported && DataScannerViewController.isAvailable {
                    QRScanner { code in if store.add(link: code) { dismiss() } else { error = "That QR code is not a purrbot link." } }
                        .frame(height: 300).clipShape(RoundedRectangle(cornerRadius: 18))
                    Text("Point the camera at the QR code on your computer: purrbot, Pair a phone (or  purrbot pair)").font(.footnote).foregroundStyle(.secondary)
                        .multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
                }
                #endif
                TextField("https://your-mac.ts.net:4748  (your own tailnet: no pairing)", text: $link)
                    .textInputAutocapitalization(.never).autocorrectionDisabled().keyboardType(.URL)
                    .padding(12).background(.white.opacity(0.07), in: RoundedRectangle(cornerRadius: 12))
                Button("Add") { if store.add(link: link) { dismiss() } else { error = "Paste the https tailnet link (or the one from  purrbot pair)." } }
                    .buttonStyle(.borderedProminent).tint(.orange).disabled(link.isEmpty)
                if let e = error { Text(e).font(.footnote).foregroundStyle(.red) }
                Spacer()
            }.padding(20).navigationTitle("Pair a computer").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
    }
}

#if !targetEnvironment(macCatalyst)
struct QRScanner: UIViewControllerRepresentable {
    var found: (String) -> Void
    func makeUIViewController(context: Context) -> DataScannerViewController {
        let v = DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])], isHighlightingEnabled: true)
        v.delegate = context.coordinator
        try? v.startScanning()
        return v
    }
    func updateUIViewController(_ v: DataScannerViewController, context: Context) {}
    func makeCoordinator() -> C { C(found) }
    final class C: NSObject, DataScannerViewControllerDelegate {
        let found: (String) -> Void; var done = false
        init(_ f: @escaping (String) -> Void) { found = f }
        func dataScanner(_ s: DataScannerViewController, didAdd items: [RecognizedItem], allItems: [RecognizedItem]) {
            guard !done else { return }
            for i in items { if case .barcode(let b) = i, let v = b.payloadStringValue { done = true; s.stopScanning(); found(v); return } }
        }
    }
}
#endif
