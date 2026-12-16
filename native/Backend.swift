import Foundation

typealias Message = [String:Any]

final class Backend {
    private let process = Process()
    private let input = Pipe()
    private let output = Pipe()
    private let keychain = Keychain()
    private let reads = DispatchQueue(label: "app.sastakode.read")
    private let writes = DispatchQueue(label: "app.sastakode.write")
    private let credentials = DispatchQueue(label: "app.sastakode.keychain")
    var receive: ((Message) -> Void)?
    private var closed = false

    func start(resources: URL) {
        // Avoid launching a binary from the current project or inheriting arbitrary NODE_OPTIONS.
        let system = ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", "/usr/sbin", "/sbin"]
        let user = NSHomeDirectory() + "/.local/bin"
        let paths = system + [user]
        let bundled = resources.deletingLastPathComponent().appendingPathComponent("MacOS/node").path
        guard let node = ([bundled] + paths.map({ $0 + "/node" })).first(where: FileManager.default.isExecutableFile) else {
            failure("Install Node.js 22.13 or newer in /opt/homebrew/bin or /usr/local/bin, then reopen Sastakode.")
            return
        }
        var env = ProcessInfo.processInfo.environment.filter { ["HOME", "TMPDIR", "USER", "LANG", "LC_ALL"].contains($0.key) }
        // Pass on explicit offline restrictions, without importing arbitrary
        // package manager settings, registries, credentials or command hooks.
        let inherited = ProcessInfo.processInfo.environment
        for flag in ["CARGO_NET_OFFLINE", "UV_OFFLINE", "PIP_NO_INDEX", "npm_config_offline"] {
            if let value = inherited[flag], value == "true" || value == "1" { env[flag] = value }
        }
        if inherited["GOPROXY"] == "off" { env["GOPROXY"] = "off" }
        env["PATH"] = paths.joined(separator: ":")
        #if SMOKE
        env["SASTAKODE_HOME"] = Smoke.home.path
        env["SASTAKODE_DEV_GATEWAY"] = inherited["SASTAKODE_DEV_GATEWAY"]
        let engine = "dev/desktop.js"
        #else
        let engine = "src/desktop.js"
        #endif
        process.executableURL = URL(fileURLWithPath: node)
        process.arguments = [resources.appendingPathComponent(engine).path]
        process.currentDirectoryURL = resources
        process.environment = env
        process.standardInput = input
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        process.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self, !self.closed else { return }
                self.failure("The coding engine stopped. Check Node.js 22.13 or newer is installed and reopen Sastakode.")
            }
        }
        do {
            try process.run()
        } catch {
            failure("Could not launch Node.js. " + error.localizedDescription)
            return
        }
        reads.async { [weak self, output] in
            var pending = Data()
            let handle = output.fileHandleForReading
            while true {
                let chunk = handle.availableData
                guard !chunk.isEmpty else { return }
                pending.append(chunk)
                while let newline = pending.firstIndex(of: 10) {
                    let line = pending[..<newline]
                    pending.removeSubrange(...newline)
                    guard let message = try? JSONSerialization.jsonObject(with: line) as? Message,
                          let type = message["type"] as? String else { continue }
                    #if SMOKE
                    fputs("From engine: " + type + "\n", stderr)
                    #endif
                    if type == "credential" {
                        self?.credentials.async { [weak self] in
                            guard let self else { return }
                            self.write(self.keychain.reply(to: message))
                        }
                    } else if type != "credentialResult" {
                        DispatchQueue.main.async { self?.receive?(message) }
                    }
                }
            }
        }
    }

    private func failure(_ message: String) {
        receive?(["type":"error","message":message])
    }

    func send(_ message: Message) {
        guard let type = message["type"] as? String, type != "credential", type != "credentialResult" else { return }
        if process.isRunning { write(message) }
        else { failure("The coding engine is unavailable. Reopen Sastakode after checking Node.js.") }
    }

    private func write(_ message: Message) {
        writes.async { [weak self, input] in
            do {
                #if SMOKE
                fputs("To engine: " + (message["type"] as? String ?? "?") + "\n", stderr)
                #endif
                var line = try JSONSerialization.data(withJSONObject: message)
                line.append(10)
                try input.fileHandleForWriting.write(contentsOf: line)
            } catch {
                DispatchQueue.main.async { self?.failure("Could not send the request to the coding engine.") }
            }
        }
    }

    func stop() {
        closed = true
        writes.sync { try? input.fileHandleForWriting.close() }
        // EOF gives the runtime a short opportunity to cancel tools and flush state.
        if process.isRunning {
            for _ in 0..<40 {
                if !process.isRunning { break }
                Thread.sleep(forTimeInterval: 0.01)
            }
            if process.isRunning { process.terminate() }
        }
    }
}
