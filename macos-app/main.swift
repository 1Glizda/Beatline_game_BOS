import Cocoa
import WebKit

@MainActor
final class ControlTowerAppDelegate: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKScriptMessageHandler {
    private var window: NSWindow!
    private var webView: WKWebView!

    private var statusDot: NSView!
    private var statusLabel: NSTextField!
    private var serverToggleBtn: NSButton!
    private var restartBtn: NSButton!
    private var webDeployBtn: NSButton!
    private var leaderboardBtn: NSButton!
    private var mobileBtn: NSButton!
    private var awakeBtn: NSButton!
    private var assetsBtn: NSButton!

    private var serverProcess: Process?
    private var tunnelProcess: Process?
    private var tunnelPipe: Pipe?
    private var publicWebUrl: String?
    private var caffeinateProcess: Process?
    private var stdoutPipe: Pipe?
    private var stderrPipe: Pipe?

    private let port = 3000
    private let controlToken = UUID().uuidString.replacingOccurrences(of: "-", with: "")
    private var projectDir: URL!
    private var logBuffer: String = ""
    private var webLoadedControl = false
    private var pollTimer: Timer?

    func applicationDidFinishLaunching(_ notification: Notification) {
        projectDir = resolveProjectDirectory()
        setupMenu()
        setupWindow()
        startServer()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        return true
    }

    func applicationWillTerminate(_ notification: Notification) {
        pollTimer?.invalidate()
        stopWebTunnel(notifyServer: false)
        stopServer()
        stopCaffeinate()
    }

    private func resolveProjectDirectory() -> URL {
        let fm = FileManager.default
        let bundleParent = Bundle.main.bundleURL.deletingLastPathComponent()
        if fm.fileExists(atPath: bundleParent.appendingPathComponent("server.js").path) {
            return bundleParent
        }
        let fallback = URL(fileURLWithPath: "/Users/bobo/Downloads/TeamBuildingGame_BOS")
        if fm.fileExists(atPath: fallback.appendingPathComponent("server.js").path) {
            return fallback
        }
        return bundleParent
    }

    private func resolveNodeExecutable() -> String {
        let fm = FileManager.default
        let candidates = [
            "/usr/local/opt/node@20/bin/node",
            "/opt/homebrew/opt/node@20/bin/node",
            "/opt/homebrew/bin/node",
            "/usr/local/bin/node",
            "/usr/bin/node"
        ]
        for path in candidates where fm.isExecutableFile(atPath: path) {
            return path
        }
        // Fallback: ask login zsh (handles nvm, fnm, volta, asdf, etc.)
        let probe = Process()
        let pipe = Pipe()
        probe.executableURL = URL(fileURLWithPath: "/bin/zsh")
        probe.arguments = ["-lc", "which node"]
        probe.standardOutput = pipe
        probe.standardError = Pipe()
        do {
            try probe.run()
            probe.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            if let found = String(data: data, encoding: .utf8)?.trimmingCharacters(in: .whitespacesAndNewlines),
               !found.isEmpty,
               fm.isExecutableFile(atPath: found) {
                return found
            }
        } catch {}
        return "/usr/local/bin/node"
    }

    private func setupMenu() {
        let mainMenu = NSMenu()
        let appMenuItem = NSMenuItem()
        mainMenu.addItem(appMenuItem)
        let appMenu = NSMenu()
        appMenu.addItem(withTitle: "Open Leaderboard", action: #selector(openLeaderboard), keyEquivalent: "l")
        appMenu.addItem(withTitle: "Restart Server", action: #selector(restartServer), keyEquivalent: "r")
        appMenu.addItem(NSMenuItem.separator())
        appMenu.addItem(withTitle: "Quit BeatLine Control Tower", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
        appMenuItem.submenu = appMenu

        // Edit menu so Cmd+C / Cmd+V / Cmd+A work inside Control Tower inputs
        let editMenuItem = NSMenuItem()
        mainMenu.addItem(editMenuItem)
        let editMenu = NSMenu(title: "Edit")
        editMenu.addItem(withTitle: "Cut", action: #selector(NSText.cut(_:)), keyEquivalent: "x")
        editMenu.addItem(withTitle: "Copy", action: #selector(NSText.copy(_:)), keyEquivalent: "c")
        editMenu.addItem(withTitle: "Paste", action: #selector(NSText.paste(_:)), keyEquivalent: "v")
        editMenu.addItem(withTitle: "Select All", action: #selector(NSText.selectAll(_:)), keyEquivalent: "a")
        editMenuItem.submenu = editMenu

        NSApp.mainMenu = mainMenu
    }

    private func setupWindow() {
        let frame = NSRect(x: 0, y: 0, width: 1240, height: 800)
        window = NSWindow(
            contentRect: frame,
            styleMask: [.titled, .closable, .miniaturizable, .resizable],
            backing: .buffered,
            defer: false
        )
        window.title = "BeatLine Control Tower"
        window.minSize = NSSize(width: 960, height: 640)
        window.appearance = NSAppearance(named: .darkAqua)
        window.backgroundColor = NSColor(red: 0.04, green: 0.055, blue: 0.10, alpha: 1.0)
        window.center()

        let root = NSView(frame: frame)
        root.autoresizingMask = [.width, .height]
        window.contentView = root

        // Native top Control Bar
        let barHeight: CGFloat = 52
        let topBar = NSView()
        topBar.translatesAutoresizingMaskIntoConstraints = false
        topBar.wantsLayer = true
        topBar.layer?.backgroundColor = NSColor(red: 0.07, green: 0.09, blue: 0.16, alpha: 1.0).cgColor
        root.addSubview(topBar)

        let divider = NSView()
        divider.translatesAutoresizingMaskIntoConstraints = false
        divider.wantsLayer = true
        divider.layer?.backgroundColor = NSColor(red: 0.35, green: 0.45, blue: 0.75, alpha: 0.28).cgColor
        root.addSubview(divider)

        statusDot = NSView()
        statusDot.translatesAutoresizingMaskIntoConstraints = false
        statusDot.wantsLayer = true
        statusDot.layer?.cornerRadius = 5.5
        statusDot.layer?.backgroundColor = NSColor.systemYellow.cgColor

        statusLabel = NSTextField(labelWithString: "Starting Server…")
        statusLabel.translatesAutoresizingMaskIntoConstraints = false
        statusLabel.font = NSFont.systemFont(ofSize: 12, weight: .bold)
        statusLabel.textColor = NSColor.white

        serverToggleBtn = makeToolbarButton("■ Stop Server", action: #selector(toggleServer))
        restartBtn = makeToolbarButton("↻ Restart", action: #selector(restartServer))
        webDeployBtn = makeToolbarButton("🌐 Go Live (Web)", action: #selector(toggleWebDeploy))
        leaderboardBtn = makeToolbarButton("📺 Open Leaderboard", action: #selector(openLeaderboard))
        leaderboardBtn.bezelColor = NSColor(red: 0.0, green: 0.78, blue: 0.68, alpha: 1.0)
        mobileBtn = makeToolbarButton("📱 Player View", action: #selector(openPlayerView))
        awakeBtn = makeToolbarButton("☕ Keep Awake: OFF", action: #selector(toggleKeepAwake))
        assetsBtn = makeToolbarButton("📂 Assets", action: #selector(openAssetsFolder))

        let leftStack = NSStackView(views: [statusDot, statusLabel])
        leftStack.orientation = .horizontal
        leftStack.alignment = .centerY
        leftStack.spacing = 8
        leftStack.translatesAutoresizingMaskIntoConstraints = false

        let rightStack = NSStackView(views: [serverToggleBtn, restartBtn, webDeployBtn, leaderboardBtn, mobileBtn, awakeBtn, assetsBtn])
        rightStack.orientation = .horizontal
        rightStack.alignment = .centerY
        rightStack.spacing = 8
        rightStack.translatesAutoresizingMaskIntoConstraints = false

        topBar.addSubview(leftStack)
        topBar.addSubview(rightStack)

        // WKWebView hosting the Control Tower web UI
        let webCfg = WKWebViewConfiguration()
        webCfg.userContentController.add(self, name: "controlTower")
        webView = WKWebView(frame: .zero, configuration: webCfg)
        webView.translatesAutoresizingMaskIntoConstraints = false
        webView.navigationDelegate = self
        webView.setValue(false, forKey: "drawsBackground")
        root.addSubview(webView)

        NSLayoutConstraint.activate([
            topBar.topAnchor.constraint(equalTo: root.topAnchor),
            topBar.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            topBar.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            topBar.heightAnchor.constraint(equalToConstant: barHeight),

            statusDot.widthAnchor.constraint(equalToConstant: 11),
            statusDot.heightAnchor.constraint(equalToConstant: 11),

            leftStack.leadingAnchor.constraint(equalTo: topBar.leadingAnchor, constant: 16),
            leftStack.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),

            rightStack.trailingAnchor.constraint(equalTo: topBar.trailingAnchor, constant: -14),
            rightStack.centerYAnchor.constraint(equalTo: topBar.centerYAnchor),

            divider.topAnchor.constraint(equalTo: topBar.bottomAnchor),
            divider.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            divider.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            divider.heightAnchor.constraint(equalToConstant: 1),

            webView.topAnchor.constraint(equalTo: divider.bottomAnchor),
            webView.leadingAnchor.constraint(equalTo: root.leadingAnchor),
            webView.trailingAnchor.constraint(equalTo: root.trailingAnchor),
            webView.bottomAnchor.constraint(equalTo: root.bottomAnchor)
        ])

        loadPlaceholderHTML("Starting BeatLine Server…")
        window.makeKeyAndOrderFront(nil)
        NSApp.activate(ignoringOtherApps: true)
    }

    private func makeToolbarButton(_ title: String, action: Selector) -> NSButton {
        let btn = NSButton(title: title, target: self, action: action)
        btn.bezelStyle = .rounded
        btn.controlSize = .regular
        btn.font = NSFont.systemFont(ofSize: 12, weight: .semibold)
        return btn
    }

    private func loadPlaceholderHTML(_ message: String) {
        webLoadedControl = false
        let html = """
        <!doctype html>
        <html>
        <head><meta charset="utf-8"><style>
          body { margin:0; height:100vh; display:flex; align-items:center; justify-content:center;
                 background:#0b0e19; color:#eef2ff; font-family:-apple-system,sans-serif; }
          .box { text-align:center; padding:28px 36px; border-radius:16px;
                 background:#151b30; border:1px solid rgba(130,160,255,0.22); }
          h2 { margin:0 0 8px; font-size:20px; color:#00f5d4; }
          p { margin:0; color:#8b98be; font-size:13px; }
        </style></head>
        <body><div class="box"><h2>BeatLine Control Tower</h2><p>\(message)</p></div></body>
        </html>
        """
        webView.loadHTMLString(html, baseURL: nil)
    }

    private func freeStalePortIfNeeded() {
        let lsof = Process()
        let pipe = Pipe()
        lsof.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        lsof.arguments = ["-t", "-iTCP:\(port)", "-sTCP:LISTEN"]
        lsof.standardOutput = pipe
        lsof.standardError = Pipe()
        do {
            try lsof.run()
            lsof.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            guard let output = String(data: data, encoding: .utf8) else { return }
            let pids = output.split(whereSeparator: \.isNewline).compactMap { Int32($0.trimmingCharacters(in: .whitespaces)) }
            for pid in pids where pid > 0 {
                appendLog("[Control Tower] Stopping previous process on port \(port) (PID \(pid))…\n")
                kill(pid, SIGTERM)
            }
            if !pids.isEmpty {
                Thread.sleep(forTimeInterval: 0.25)
            }
        } catch {}
    }

    // MARK: - Server Lifecycle
    private func startServer() {
        if serverProcess?.isRunning == true { return }
        freeStalePortIfNeeded()

        let serverScript = projectDir.appendingPathComponent("server.js")
        guard FileManager.default.fileExists(atPath: serverScript.path) else {
            updateStatus(running: false, text: "server.js not found")
            loadPlaceholderHTML("Could not find server.js in \(projectDir.path)")
            return
        }

        let nodePath = resolveNodeExecutable()
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: nodePath)
        proc.arguments = [serverScript.path]
        proc.currentDirectoryURL = projectDir

        var env = ProcessInfo.processInfo.environment
        env["PORT"] = String(port)
        env["CONTROL_TOKEN"] = controlToken
        proc.environment = env

        let outPipe = Pipe()
        let errPipe = Pipe()
        proc.standardOutput = outPipe
        proc.standardError = errPipe
        self.stdoutPipe = outPipe
        self.stderrPipe = errPipe

        outPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async {
                self?.appendLog(chunk)
            }
        }
        errPipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async {
                self?.appendLog("[stderr] " + chunk)
            }
        }

        proc.terminationHandler = { [weak self] terminated in
            DispatchQueue.main.async {
                self?.appendLog("\n[Control Tower] Server exited with code \(terminated.terminationStatus).\n")
                self?.updateStatus(running: false, text: "Server Stopped")
                if self?.serverProcess === terminated {
                    self?.serverProcess = nil
                }
            }
        }

        do {
            appendLog("[Control Tower] Launching \(nodePath) server.js…\n")
            try proc.run()
            self.serverProcess = proc
            updateStatus(running: true, text: "Starting on :\(port)…", starting: true)
            waitForServerAndLoadUI()
        } catch {
            appendLog("[Control Tower] Launch failed: \(error.localizedDescription)\n")
            updateStatus(running: false, text: "Launch Failed")
            loadPlaceholderHTML("Failed to launch Node.js: \(error.localizedDescription)")
        }
    }

    private func stopServer() {
        pollTimer?.invalidate()
        pollTimer = nil
        stdoutPipe?.fileHandleForReading.readabilityHandler = nil
        stderrPipe?.fileHandleForReading.readabilityHandler = nil

        if let proc = serverProcess, proc.isRunning {
            proc.terminate()
            proc.waitUntilExit()
        }
        serverProcess = nil
        updateStatus(running: false, text: "Server Stopped")
    }

    private func waitForServerAndLoadUI() {
        pollTimer?.invalidate()
        var attempts = 0
        pollTimer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                attempts += 1
                if attempts > 40 {
                    self.pollTimer?.invalidate()
                    self.pollTimer = nil
                    self.updateStatus(running: false, text: "Server Timeout")
                    return
                }
                guard let url = URL(string: "http://127.0.0.1:\(self.port)/api/info") else { return }
                let task = URLSession.shared.dataTask(with: url) { _, resp, _ in
                    guard let http = resp as? HTTPURLResponse, http.statusCode == 200 else { return }
                    DispatchQueue.main.async {
                        self.pollTimer?.invalidate()
                        self.pollTimer = nil
                        self.updateStatus(running: true, text: "ONLINE · Port \(self.port)")
                        if let controlUrl = URL(string: "http://127.0.0.1:\(self.port)/control?token=\(self.controlToken)") {
                            self.webView.load(URLRequest(url: controlUrl))
                        }
                    }
                }
                task.resume()
            }
        }
    }

    private func updateStatus(running: Bool, text: String, starting: Bool = false) {
        statusLabel.stringValue = text
        if starting {
            statusDot.layer?.backgroundColor = NSColor.systemYellow.cgColor
        } else if running {
            statusDot.layer?.backgroundColor = NSColor.systemGreen.cgColor
        } else {
            statusDot.layer?.backgroundColor = NSColor.systemRed.cgColor
        }
        serverToggleBtn.title = running ? "■ Stop Server" : "▶ Start Server"
    }

    private func appendLog(_ chunk: String) {
        logBuffer += chunk
        if logBuffer.count > 40000 {
            logBuffer = String(logBuffer.suffix(30000))
        }
        guard webLoadedControl else { return }
        pushLogChunkToWebView(chunk)
    }

    private func pushLogChunkToWebView(_ chunk: String) {
        guard let jsonData = try? JSONSerialization.data(withJSONObject: [chunk]),
              let jsonStr = String(data: jsonData, encoding: .utf8) else { return }
        let js = "if (window.appendNativeLog) { window.appendNativeLog((\(jsonStr))[0]); }"
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        if webView.url?.path == "/control" {
            webLoadedControl = true
            if !logBuffer.isEmpty {
                pushLogChunkToWebView(logBuffer)
            }
        }
    }

    private func resolveCloudflaredExecutable() -> String? {
        let fm = FileManager.default
        let home = fm.homeDirectoryForCurrentUser.path
        let candidates = [
            "\(home)/.local/bin/cloudflared",
            "\(home)/bin/cloudflared",
            "/opt/homebrew/bin/cloudflared",
            "/usr/local/bin/cloudflared",
            "/usr/local/opt/cloudflared/bin/cloudflared",
            "/opt/homebrew/opt/cloudflared/bin/cloudflared",
            "/usr/bin/cloudflared"
        ]
        for path in candidates where fm.isExecutableFile(atPath: path) {
            return path
        }
        let probe = Process()
        let pipe = Pipe()
        probe.executableURL = URL(fileURLWithPath: "/bin/zsh")
        probe.arguments = ["-ic", "which cloudflared"]
        probe.standardOutput = pipe
        probe.standardError = Pipe()
        do {
            try probe.run()
            probe.waitUntilExit()
            let data = pipe.fileHandleForReading.readDataToEndOfFile()
            if let found = String(data: data, encoding: .utf8)?
                .split(whereSeparator: \.isNewline)
                .last
                .map({ String($0).trimmingCharacters(in: .whitespacesAndNewlines) }),
               !found.isEmpty,
               fm.isExecutableFile(atPath: found) {
                return found
            }
        } catch {}
        return nil
    }

    func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let dict = message.body as? [String: Any],
              let action = dict["action"] as? String else { return }
        if action == "goLiveWeb" {
            if tunnelProcess?.isRunning != true {
                toggleWebDeploy()
            }
        } else if action == "useLan" {
            if tunnelProcess?.isRunning == true {
                stopWebTunnel(notifyServer: true)
            }
        }
    }

    private func notifyServerPublicUrl(_ urlStr: String) {
        guard let url = URL(string: "http://127.0.0.1:\(port)/api/host/cmd") else { return }
        var req = URLRequest(url: url)
        req.httpMethod = "POST"
        req.setValue("application/json", forHTTPHeaderField: "Content-Type")
        req.setValue(controlToken, forHTTPHeaderField: "x-control-token")
        let body: [String: String] = ["action": "set_public_url", "url": urlStr]
        req.httpBody = try? JSONSerialization.data(withJSONObject: body)
        URLSession.shared.dataTask(with: req).resume()
    }

    private func extractTryCloudflareUrl(from text: String) -> String? {
        guard let regex = try? NSRegularExpression(pattern: "https://[a-zA-Z0-9-]+\\.trycloudflare\\.com") else {
            return nil
        }
        let range = NSRange(text.startIndex..<text.endIndex, in: text)
        if let match = regex.firstMatch(in: text, range: range),
           let swiftRange = Range(match.range, in: text) {
            return String(text[swiftRange])
        }
        return nil
    }

    @objc private func toggleWebDeploy() {
        if tunnelProcess?.isRunning == true {
            stopWebTunnel(notifyServer: true)
            return
        }
        guard serverProcess?.isRunning == true else {
            appendLog("[Web Deploy] Start the server first before going live.\n")
            return
        }
        guard let cfPath = resolveCloudflaredExecutable() else {
            let alert = NSAlert()
            alert.messageText = "Install cloudflared for 1-Click Web Deploy"
            alert.informativeText = "Cloudflare Tunnel lets anyone join your game over the internet with a free instant HTTPS + WSS link.\n\nRun this once in Terminal:\nbrew install cloudflared\n\nThen click 🌐 Go Live (Web) again."
            alert.addButton(withTitle: "Copy Install Command")
            alert.addButton(withTitle: "OK")
            if alert.runModal() == .alertFirstButtonReturn {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString("brew install cloudflared", forType: .string)
            }
            return
        }

        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: cfPath)
        proc.arguments = ["tunnel", "--url", "http://127.0.0.1:\(port)", "--no-autoupdate"]
        let pipe = Pipe()
        proc.standardOutput = pipe
        proc.standardError = pipe
        self.tunnelPipe = pipe

        pipe.fileHandleForReading.readabilityHandler = { [weak self] handle in
            let data = handle.availableData
            guard !data.isEmpty, let chunk = String(data: data, encoding: .utf8) else { return }
            DispatchQueue.main.async {
                guard let self else { return }
                self.appendLog("[web] " + chunk)
                if self.publicWebUrl == nil, let foundUrl = self.extractTryCloudflareUrl(from: chunk) {
                    self.publicWebUrl = foundUrl
                    self.webDeployBtn.title = "🌐 Stop Web"
                    self.webDeployBtn.bezelColor = NSColor(red: 0.95, green: 0.22, blue: 0.55, alpha: 1.0)
                    self.updateStatus(running: true, text: "LIVE WEB · \(foundUrl.replacingOccurrences(of: "https://", with: ""))")
                    self.notifyServerPublicUrl(foundUrl)
                    self.appendLog("\n[Web Deploy] PUBLIC HTTPS URL READY: \(foundUrl)\n")
                }
            }
        }

        proc.terminationHandler = { [weak self] _ in
            DispatchQueue.main.async {
                guard let self else { return }
                self.tunnelProcess = nil
                self.publicWebUrl = nil
                self.webDeployBtn.title = "🌐 Go Live (Web)"
                self.webDeployBtn.bezelColor = nil
                if self.serverProcess?.isRunning == true {
                    self.updateStatus(running: true, text: "ONLINE · Port \(self.port)")
                }
            }
        }

        do {
            try proc.run()
            self.tunnelProcess = proc
            self.publicWebUrl = nil
            self.webDeployBtn.title = "🌐 Connecting…"
            appendLog("[Web Deploy] Starting Cloudflare Quick Tunnel…\n")
        } catch {
            appendLog("[Web Deploy] Failed to start cloudflared: \(error.localizedDescription)\n")
        }
    }

    private func stopWebTunnel(notifyServer: Bool) {
        tunnelPipe?.fileHandleForReading.readabilityHandler = nil
        if let proc = tunnelProcess, proc.isRunning {
            proc.terminate()
        }
        tunnelProcess = nil
        publicWebUrl = nil
        webDeployBtn?.title = "🌐 Go Live (Web)"
        webDeployBtn?.bezelColor = nil
        if notifyServer {
            notifyServerPublicUrl("")
            appendLog("[Web Deploy] Public web tunnel stopped. Reverted to LAN IP.\n")
            if serverProcess?.isRunning == true {
                updateStatus(running: true, text: "ONLINE · Port \(port)")
            }
        }
    }

    // MARK: - Actions
    @objc private func toggleServer() {
        if serverProcess?.isRunning == true {
            stopWebTunnel(notifyServer: false)
            stopServer()
            loadPlaceholderHTML("Server is stopped. Click <strong>▶ Start Server</strong> in the toolbar to go live.")
        } else {
            loadPlaceholderHTML("Starting BeatLine Server…")
            startServer()
        }
    }

    @objc private func restartServer() {
        stopWebTunnel(notifyServer: false)
        stopServer()
        loadPlaceholderHTML("Restarting BeatLine Server…")
        startServer()
    }

    @objc private func openLeaderboard() {
        let base = publicWebUrl ?? "http://localhost:\(port)"
        if let url = URL(string: "\(base)/leaderboard") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func openPlayerView() {
        let base = publicWebUrl ?? "http://localhost:\(port)"
        if let url = URL(string: "\(base)/") {
            NSWorkspace.shared.open(url)
        }
    }

    @objc private func openAssetsFolder() {
        let assetsDir = projectDir.appendingPathComponent("public/assets")
        NSWorkspace.shared.open(assetsDir)
    }

    @objc private func toggleKeepAwake() {
        if let caf = caffeinateProcess, caf.isRunning {
            stopCaffeinate()
        } else {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: "/usr/bin/caffeinate")
            proc.arguments = ["-dimsu"]
            do {
                try proc.run()
                caffeinateProcess = proc
                awakeBtn.title = "☕ Keep Awake: ON"
                appendLog("[Control Tower] macOS sleep prevention enabled (caffeinate -dimsu).\n")
            } catch {
                appendLog("[Control Tower] Failed to start caffeinate: \(error.localizedDescription)\n")
            }
        }
    }

    private func stopCaffeinate() {
        if let caf = caffeinateProcess, caf.isRunning {
            caf.terminate()
        }
        caffeinateProcess = nil
        awakeBtn?.title = "☕ Keep Awake: OFF"
    }
}

MainActor.assumeIsolated {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    let delegate = ControlTowerAppDelegate()
    app.delegate = delegate
    app.run()
}
