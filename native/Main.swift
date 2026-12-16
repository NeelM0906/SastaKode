import AppKit
import WebKit

private final class ProjectWindow: NSWindow {
    private var down: NSEvent?

    override func sendEvent(_ event: NSEvent) {
        if event.type == .leftMouseDown { down = event }
        if event.type == .leftMouseUp { down = nil }
        super.sendEvent(event)
    }

    func dragTitle() {
        if let down, NSEvent.pressedMouseButtons & 1 != 0 {
            performDrag(with: down)
        }
    }
}

@main
@MainActor
final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private let backend = Backend()
    private var window: ProjectWindow!
    private var web: WKWebView!
    private let resources = Bundle.main.resourceURL!
    private var index: URL { resources.appendingPathComponent("ui/index.html") }
    private var loaded = false
    private var queued: [Message] = []
    private var sent = false
    private var selecting = false

    static func main() {
        signal(SIGPIPE, SIG_IGN)
        let app = NSApplication.shared
        let delegate = App()
        app.delegate = delegate
        app.setActivationPolicy(.regular)
        withExtendedLifetime(delegate) { app.run() }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        configureMenu()
        let frame = NSScreen.main?.visibleFrame.size ?? NSSize(width: 1240, height: 810)
        let width = max(880, min(1240, frame.width - 30))
        let height = max(600, min(810, frame.height - 24))
        window = ProjectWindow(contentRect: NSRect(x: 0, y: 0, width: width, height: height),
                               styleMask: [.titled, .closable, .resizable, .miniaturizable, .fullSizeContentView],
                               backing: .buffered, defer: false)
        window.title = "Sastakode"
        window.titleVisibility = .hidden
        window.titlebarAppearsTransparent = true
        window.isReleasedWhenClosed = false
        window.isMovableByWindowBackground = false
        window.backgroundColor = .white
        window.minSize = NSSize(width: 880, height: 600)
        window.center()
        #if !SMOKE
        window.setFrameAutosaveName("Sastakode")
        #endif

        let config = WKWebViewConfiguration()
        config.websiteDataStore = .nonPersistent()
        config.preferences.javaScriptCanOpenWindowsAutomatically = false
        config.userContentController.add(self, name: "sasta")
        web = WKWebView(frame: .zero, configuration: config)
        web.navigationDelegate = self
        web.underPageBackgroundColor = .white
        web.allowsBackForwardNavigationGestures = false
        window.contentView = web
        window.makeFirstResponder(web)
        window.makeKeyAndOrderFront(nil)
        #if !SMOKE
        NSApp.activate(ignoringOtherApps: true)
        #else
        DispatchQueue.main.asyncAfter(deadline: .now() + 60) { Smoke.fail("Timed out") }
        #endif

        backend.receive = { [weak self] message in self?.emit(message) }
        backend.start(resources: resources)
        web.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }

    private func configureMenu() {
        let main = NSMenu()
        func group(_ name: String) -> NSMenu {
            let menu = NSMenu(title: name)
            let item = NSMenuItem()
            item.submenu = menu
            main.addItem(item)
            return menu
        }
        let app = group("Sastakode")
        app.addItem(withTitle: "About Sastakode", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)), keyEquivalent: "")
        app.addItem(.separator())
        app.addItem(withTitle: "Settings…", action: #selector(settings), keyEquivalent: ",").target = self
        app.addItem(.separator())
        app.addItem(withTitle: "Hide Sastakode", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
        app.addItem(withTitle: "Quit Sastakode", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        let file = group("File")
        file.addItem(withTitle: "New Session", action: #selector(newSession), keyEquivalent: "n").target = self
        file.addItem(withTitle: "Open Folder…", action: #selector(pickFolder), keyEquivalent: "o").target = self
        file.addItem(withTitle: "Add Files…", action: #selector(addFiles), keyEquivalent: "u").target = self
        file.addItem(.separator())
        file.addItem(withTitle: "Close", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
        let edit = group("Edit")
        for (title, action, key) in [("Undo", "undo:", "z"), ("Redo", "redo:", "Z"),
                                    ("Cut", "cut:", "x"), ("Copy", "copy:", "c"),
                                    ("Paste", "paste:", "v"), ("Select All", "selectAll:", "a")] {
            if title == "Cut" { edit.addItem(.separator()) }
            edit.addItem(withTitle: title, action: Selector(action), keyEquivalent: key)
        }
        let view = group("View")
        view.addItem(withTitle: "Toggle Sidebar", action: #selector(toggleSidebar), keyEquivalent: "b").target = self
        let win = group("Window")
        win.addItem(withTitle: "Minimize", action: #selector(NSWindow.performMiniaturize(_:)), keyEquivalent: "m")
        win.addItem(withTitle: "Zoom", action: #selector(NSWindow.performZoom(_:)), keyEquivalent: "")
        NSApp.windowsMenu = win
        NSApp.mainMenu = main
    }

    @objc private func newSession() { emit(["type":"newSession"]) }
    @objc private func settings() { emit(["type":"settings"]) }
    @objc private func addFiles() { emit(["type":"pickFiles"]) }
    @objc private func toggleSidebar() { emit(["type":"toggleSidebar"]) }

    @objc private func pickFolder() {
        guard !selecting else { return }
        selecting = true
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.canCreateDirectories = true
        panel.allowsMultipleSelection = false
        panel.prompt = "Open Project"
        panel.beginSheetModal(for: window) { [weak self] response in
            self?.selecting = false
            guard response == .OK, let url = panel.url else { return }
            self?.emit(["type":"folder","root":url.resolvingSymlinksInPath().path])
        }
    }

    // Only the engine learns where attachments are. The interface gets names.
    private func pickAttachments(session: String, folder: Bool) {
        guard !selecting else { return }
        selecting = true
        let panel = NSOpenPanel()
        panel.canChooseDirectories = folder
        panel.canChooseFiles = !folder
        panel.allowsMultipleSelection = true
        panel.prompt = "Add"
        panel.beginSheetModal(for: window) { [weak self] response in
            self?.selecting = false
            guard response == .OK, !panel.urls.isEmpty else { return }
            self?.backend.send(["type":"attach","id":session,"paths":panel.urls.map(\.path)])
        }
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard message.frameInfo.isMainFrame,
              let body = message.body as? Message,
              let type = body["type"] as? String else { return }
        switch type {
        case "drag": window.dragTitle()
        case "pilotDownload": NSWorkspace.shared.open(URL(string: "https://sastakode-pilot.vercel.app/download.html")!)
        case "privacy": NSWorkspace.shared.open(URL(string: "https://sastakode-pilot.vercel.app/privacy.html")!)
        case "pickFolder": pickFolder()
        case "pickAttachments":
            guard let session = body["id"] as? String else { return }
            pickAttachments(session: session, folder: body["folder"] as? Bool == true)
        case "reveal":
            guard let path = body["root"] as? String, path.hasPrefix("/") else { return }
            var directory: ObjCBool = false
            guard FileManager.default.fileExists(atPath: path, isDirectory: &directory), directory.boolValue else { return }
            NSWorkspace.shared.selectFile(nil, inFileViewerRootedAtPath: path)
        case "credential", "credentialResult": return
        default: backend.send(body)
        }
    }

    // No external or frame navigations can inherit the native command bridge.
    func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                 decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let allowed = action.targetFrame?.isMainFrame == true &&
            action.request.url?.isFileURL == true && action.request.url?.path == index.path && !loaded
        #if SMOKE
        if !allowed && !loaded { Smoke.fail("Unexpected initial navigation to " + String(describing: action.request.url)) }
        #endif
        decisionHandler(allowed ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loaded = true
        deliver()
        #if SMOKE
        fputs("Loaded Sastakode interface.\n", stderr)
        Smoke.run(webView)
        #endif
    }

    #if SMOKE
    func webView(_ webView: WKWebView, didFailProvisionalNavigation: WKNavigation!, withError error: Error) {
        Smoke.fail(error.localizedDescription)
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
        Smoke.fail(error.localizedDescription)
    }
    #endif

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        loaded = false
        webView.loadFileURL(index, allowingReadAccessTo: index.deletingLastPathComponent())
    }

    private func emit(_ message: Message) {
        queued.append(message)
        deliver()
    }

    private func deliver() {
        guard loaded, !queued.isEmpty, !sent else { return }
        sent = true
        let batch = queued
        queued.removeAll(keepingCapacity: true)
        web.callAsyncJavaScript("for (const event of batch) window.receive(event);",
                                arguments: ["batch": batch], in: nil, in: .page) { [weak self] result in
            #if SMOKE
            if case .failure(let error) = result { Smoke.fail(error.localizedDescription) }
            #endif
            self?.sent = false
            self?.deliver()
        }
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { true }
    func applicationWillTerminate(_ notification: Notification) {
        web?.configuration.userContentController.removeScriptMessageHandler(forName: "sasta")
        backend.stop()
        #if SMOKE
        try? FileManager.default.removeItem(at: Smoke.home)
        #endif
    }
}

#if SMOKE
@MainActor
enum Smoke {
    nonisolated static let home = FileManager.default.temporaryDirectory.appendingPathComponent("Sastakode-smoke-" + UUID().uuidString)
    static func option(_ key: String) -> String? {
        let args = CommandLine.arguments
        guard let pos = args.firstIndex(of: key), pos + 1 < args.count else { return nil }
        return args[pos + 1]
    }

    static func fail(_ message: String) -> Never {
        FileHandle.standardError.write(Data(("Smoke test failed: " + message + "\n").utf8))
        exit(1)
    }

    static func run(_ web: WKWebView) {
        let script = option("--script").map { path in
            do { return try String(contentsOfFile: path, encoding: .utf8) }
            catch { fail(error.localizedDescription) }
        } ?? "return document.title;"
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.6) {
            web.callAsyncJavaScript(script, arguments: [:], in: nil, in: .page) { result in
                switch result {
                case .failure(let error): fail(String(describing: (error as NSError).userInfo))
                case .success(let value):
                    print(value)
                    fflush(stdout)
                    guard let path = option("--snapshot") else { NSApp.terminate(nil); return }
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) {
                        web.takeSnapshot(with: nil) { image, error in
                            guard let tiff = image?.tiffRepresentation,
                                  let bitmap = NSBitmapImageRep(data: tiff),
                                  let png = bitmap.representation(using: .png, properties: [:]) else {
                                fail(error?.localizedDescription ?? "No snapshot")
                            }
                            do { try png.write(to: URL(fileURLWithPath: path)) }
                            catch { fail(error.localizedDescription) }
                            NSApp.terminate(nil)
                        }
                    }
                }
            }
        }
    }
}
#endif
