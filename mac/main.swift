// Aktien-Cockpit als Mac-App: ein Fenster um die veroeffentlichte Seite.
//
// Die Seite selbst wird nicht mitgeliefert, sondern geladen - so ist die App immer
// auf dem Stand der Website. Zusaetzlich bekommt sie eine Bruecke fuer zwei Dinge,
// die ein Browser nicht darf: Yahoo direkt abfragen und mit Ollama auf diesem Mac
// sprechen. Beides ist auf feste Adressen begrenzt. Den Depot-Vortrag liest ein Helfer
// (stimme.py) ohne Netz vor.
import Cocoa
import WebKit
import UserNotifications

let start = URL(string: ProcessInfo.processInfo.environment["COCKPIT_URL"] ?? "https://axelrock2.github.io/Aktienanalyse/")!
let grund = NSColor(srgbRed: 0x15/255, green: 0x19/255, blue: 0x20/255, alpha: 1)

/// Gehoert die Adresse zur eigenen Seite? Nicht nur zur Domain: Dort koennen andere Projekte liegen.
func eigene(_ u: URL?) -> Bool {
    guard let u, u.scheme == start.scheme, u.host == start.host, u.port == start.port else { return false }
    let ordner = start.path.hasSuffix("/") ? start.path : start.path + "/"
    return (u.path + "/").hasPrefix(ordner)
}

final class Bruecke: NSObject, WKScriptMessageHandlerWithReply {
    private let netz: URLSession = {
        let k = URLSessionConfiguration.ephemeral
        k.httpAdditionalHeaders = ["User-Agent": "Mozilla/5.0"]
        k.httpCookieStorage = nil
        k.timeoutIntervalForRequest = 240          // Qwen rechnet, bevor das erste Zeichen kommt
        k.httpMaximumConnectionsPerHost = 4
        return URLSession(configuration: k, delegate: KeinUmweg(), delegateQueue: nil)
    }()

    /// Weiterleitungen koennten aus den erlaubten Adressen hinausfuehren.
    private final class KeinUmweg: NSObject, URLSessionTaskDelegate {
        func urlSession(_ s: URLSession, task: URLSessionTask, willPerformHTTPRedirection r: HTTPURLResponse,
                        newRequest: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
    }

    static func erlaubt(_ u: URL, _ methode: String) -> Bool {
        if u.scheme == "https", ["query1.finance.yahoo.com", "query2.finance.yahoo.com"].contains(u.host), u.port == nil { return methode == "GET" }
        if u.scheme == "http", u.host == "localhost", u.port == 11434 {
            return (methode == "GET" && u.path == "/api/tags") || (methode == "POST" && u.path == "/api/chat")
        }
        return false
    }

    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage,
                               replyHandler antwort: @escaping (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, eigene(m.frameInfo.request.url),
              let d = m.body as? [String: Any], let s = d["url"] as? String, let u = URL(string: s),
              let methode = d["method"] as? String, Bruecke.erlaubt(u, methode)
        else { return antwort(nil, "Adresse nicht erlaubt") }
        var r = URLRequest(url: u, cachePolicy: .reloadIgnoringLocalCacheData)
        r.httpMethod = methode
        if u.host != "localhost" { r.timeoutInterval = 20 }
        if methode == "POST", let b = d["body"] as? String {
            r.httpBody = Data(b.utf8)
            r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        netz.dataTask(with: r) { daten, a, f in
            DispatchQueue.main.async {
                guard let a = a as? HTTPURLResponse, let daten else { return antwort(nil, f?.localizedDescription ?? "Keine Antwort") }
                antwort(["status": a.statusCode, "text": String(decoding: daten, as: UTF8.self)], nil)
            }
        }.resume()
    }
}

/// Kursmarken als Mitteilung. Die Seite entscheidet, wann; hier wird nur angezeigt.
final class Melder: NSObject, WKScriptMessageHandlerWithReply {
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage,
                               replyHandler antwort: @escaping (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, eigene(m.frameInfo.request.url), let d = m.body as? [String: String]
        else { return antwort(nil, "Nicht erlaubt") }
        let z = UNUserNotificationCenter.current()
        z.requestAuthorization(options: [.alert, .sound]) { ja, _ in
            if ja, let titel = d["titel"], let text = d["text"] {
                let i = UNMutableNotificationContent()
                i.title = String(titel.prefix(80)); i.body = String(text.prefix(200)); i.sound = .default
                i.userInfo = ["sym": d["sym"] ?? ""]
                z.add(UNNotificationRequest(identifier: UUID().uuidString, content: i, trigger: nil))
            }
            DispatchQueue.main.async { antwort(ja, nil) }
        }
    }
}

/// Natuerliche Stimme: stimme.py laeuft nebenher und bekommt je Satz eine Zeile. Ohne Modell im
/// Ordner gibt es die Bruecke nicht, dann spricht die Seite mit der Systemstimme.
final class Stimme: NSObject, WKScriptMessageHandlerWithReply {
    static let modell = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("Aktien-Cockpit/stimme/de_DE-thorsten-medium.onnx")
    static var da: Bool { FileManager.default.fileExists(atPath: modell.path) && Bundle.main.url(forResource: "stimme", withExtension: "py") != nil }
    private var prozess: Process?, ein: FileHandle?, rest = Data(), nr = 0
    private var offen: [Int: (Any?, String?) -> Void] = [:]

    private func starte() throws {
        let p = Process(), i = Pipe(), o = Pipe()
        p.executableURL = URL(fileURLWithPath: "/usr/bin/python3")
        p.arguments = [Bundle.main.url(forResource: "stimme", withExtension: "py")!.path, Stimme.modell.path]
        p.standardInput = i; p.standardOutput = o; p.standardError = FileHandle.nullDevice
        rest = Data()
        o.fileHandleForReading.readabilityHandler = { h in
            let d = h.availableData
            if d.isEmpty { h.readabilityHandler = nil; return }
            DispatchQueue.main.async { if self.prozess === p { self.lies(d) } }
        }
        p.terminationHandler = { _ in DispatchQueue.main.async { if self.prozess === p { self.ende() } } }
        try p.run()
        /* Stirbt der Helfer, darf das Schreiben nicht die ganze App beenden. */
        _ = fcntl(i.fileHandleForWriting.fileDescriptor, F_SETNOSIGPIPE, 1)
        prozess = p; ein = i.fileHandleForWriting
    }
    private func ende() {
        prozess = nil; ein = nil
        let alle = offen.values; offen = [:]
        alle.forEach { $0(nil, "Die Stimme ist nicht verfügbar") }
    }
    private func lies(_ d: Data) {
        rest.append(d)
        while let n = rest.firstIndex(of: 10) {
            let zeile = rest[rest.startIndex..<n]; rest = Data(rest[(n + 1)...])
            guard let j = try? JSONSerialization.jsonObject(with: Data(zeile)) as? [String: Any], let id = j["id"] as? Int, let f = offen.removeValue(forKey: id) else { continue }
            if let w = j["wav"] as? String { f(w, nil) } else { f(nil, "Satz nicht gesprochen") }
        }
    }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage,
                               replyHandler antwort: @escaping (Any?, String?) -> Void) {
        guard m.frameInfo.isMainFrame, eigene(m.frameInfo.request.url), let d = m.body as? [String: Any], let text = d["text"] as? String
        else { return antwort(nil, "Nicht erlaubt") }
        nr += 1
        let auftrag: [String: Any] = ["id": nr, "text": String(text.prefix(1200)), "stimme": d["stimme"] as? String ?? "jonas", "tempo": d["tempo"] as? Double ?? 1]
        do {
            if prozess == nil { try starte() }
            offen[nr] = antwort
            try ein!.write(contentsOf: JSONSerialization.data(withJSONObject: auftrag) + Data([10]))
        } catch { if offen.removeValue(forKey: nr) != nil || prozess == nil { antwort(nil, "Die Stimme ist nicht verfügbar") } }
    }
}

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate, UNUserNotificationCenterDelegate {
    private var thema: NSKeyValueObservation?
    /// Haelt den Takt auch bei verdecktem Fenster; der Mac darf trotzdem schlafen.
    let wach = ProcessInfo.processInfo.beginActivity(options: .userInitiatedAllowingIdleSystemSleep, reason: "Kursmarken pruefen")
    var fenster: NSWindow!
    var web: WKWebView!
    var neuVersuch: Timer?

    func applicationDidFinishLaunching(_ n: Notification) {
        let k = WKWebViewConfiguration()
        k.userContentController.addScriptMessageHandler(Bruecke(), contentWorld: .page, name: "netz")
        k.userContentController.addScriptMessageHandler(Melder(), contentWorld: .page, name: "melden")
        k.userContentController.addScriptMessageHandler(Stimme(), contentWorld: .page, name: "stimme")
        k.mediaTypesRequiringUserActionForPlayback = []          // Satz fuer Satz, der Klick liegt dann schon zurueck
        k.preferences.inactiveSchedulingPolicy = .none
        UNUserNotificationCenter.current().delegate = self
        k.userContentController.addUserScript(WKUserScript(source: """
            window.akNativ = (url, method = "GET", body = null) => webkit.messageHandlers.netz.postMessage({ url, method, body });
            window.akMelden = d => webkit.messageHandlers.melden.postMessage(d);
            \(Stimme.da ? "window.akSprich = d => webkit.messageHandlers.stimme.postMessage(d);" : "")
            """, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        web = WKWebView(frame: .zero, configuration: k)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.underPageBackgroundColor = grund
        web.setValue(false, forKey: "drawsBackground")
        web.allowsMagnification = true

        fenster = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1320, height: 860),
                           styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false)
        fenster.title = "Aktien-Cockpit"
        fenster.titleVisibility = .hidden
        fenster.titlebarAppearsTransparent = true
        fenster.appearance = NSAppearance(named: .darkAqua)
        fenster.backgroundColor = grund
        fenster.minSize = NSSize(width: 420, height: 480)
        fenster.isReleasedWhenClosed = false
        fenster.contentView = web
        /* Die Seite nennt ihre Hintergrundfarbe (hell oder dunkel); das Fenster zieht mit. */
        thema = web.observe(\.themeColor) { [weak self] w, _ in
            guard let self, let f = w.themeColor?.usingColorSpace(.sRGB) else { return }
            self.fenster.backgroundColor = f
            w.underPageBackgroundColor = f
            self.fenster.appearance = NSAppearance(named: f.brightnessComponent > 0.5 ? .aqua : .darkAqua)
        }
        fenster.center()
        fenster.setFrameAutosaveName("Hauptfenster")
        vorne(UserDefaults.standard.bool(forKey: "vorne"))
        NSApp.mainMenu = menue()
        fenster.makeKeyAndOrderFront(nil)
        NSApp.activate()
        lade()
    }

    func applicationShouldHandleReopen(_ a: NSApplication, hasVisibleWindows: Bool) -> Bool {
        fenster.makeKeyAndOrderFront(nil); return true
    }
    func applicationSupportsSecureRestorableState(_ a: NSApplication) -> Bool { true }

    @objc func lade() { web.load(URLRequest(url: start, cachePolicy: .reloadRevalidatingCacheData)) }

    // MARK: Mitteilungen

    func userNotificationCenter(_ c: UNUserNotificationCenter, willPresent n: UNNotification,
                                withCompletionHandler f: @escaping (UNNotificationPresentationOptions) -> Void) { f([.banner, .list, .sound]) }
    func userNotificationCenter(_ c: UNUserNotificationCenter, didReceive r: UNNotificationResponse, withCompletionHandler f: @escaping () -> Void) {
        let sym = r.notification.request.content.userInfo["sym"] as? String ?? ""
        DispatchQueue.main.async {
            self.fenster.makeKeyAndOrderFront(nil); NSApp.activate()
            self.web.callAsyncJavaScript("window.akOeffne && akOeffne(sym)", arguments: ["sym": sym], in: nil, in: .page)
            f()
        }
    }

    // MARK: Menue

    func menue() -> NSMenu {
        let haupt = NSMenu()
        func unter(_ titel: String, _ punkte: [NSMenuItem]) {
            let i = NSMenuItem(), m = NSMenu(title: titel)
            punkte.forEach(m.addItem); i.submenu = m; haupt.addItem(i)
        }
        func p(_ t: String, _ a: Selector?, _ k: String = "", _ mod: NSEvent.ModifierFlags = .command) -> NSMenuItem {
            let i = NSMenuItem(title: t, action: a, keyEquivalent: k); i.keyEquivalentModifierMask = mod; return i
        }
        func bereich(_ t: String, _ id: String, _ k: String) -> NSMenuItem {
            let i = p(t, #selector(zeige(_:)), k); i.representedObject = id; return i
        }
        unter("Aktien-Cockpit", [
            p("Über Aktien-Cockpit", #selector(NSApplication.orderFrontStandardAboutPanel(_:))), .separator(),
            p("Aktien-Cockpit ausblenden", #selector(NSApplication.hide(_:)), "h"),
            p("Andere ausblenden", #selector(NSApplication.hideOtherApplications(_:)), "h", [.command, .option]), .separator(),
            p("Aktien-Cockpit beenden", #selector(NSApplication.terminate(_:)), "q")])
        unter("Bearbeiten", [
            p("Widerrufen", Selector(("undo:")), "z"), p("Wiederholen", Selector(("redo:")), "z", [.command, .shift]), .separator(),
            p("Ausschneiden", #selector(NSText.cut(_:)), "x"), p("Kopieren", #selector(NSText.copy(_:)), "c"),
            p("Einsetzen", #selector(NSText.paste(_:)), "v"), p("Alles auswählen", #selector(NSText.selectAll(_:)), "a")])
        unter("Darstellung", [
            bereich("Übersicht", "heute", "1"), bereich("Entdecken", "entdecken", "2"),
            bereich("Chancen", "chancen", "3"), bereich("Depot", "depot", "4"), .separator(),
            p("Aktie suchen", #selector(suche), "f"),
            p("Kurse aktualisieren", #selector(aktualisiere), "r"),
            p("Seite neu laden", #selector(lade), "r", [.command, .shift]), .separator(),
            p("Vergrößern", #selector(groesser), "+"), p("Verkleinern", #selector(kleiner), "-"),
            p("Originalgröße", #selector(normal), "0")])
        let v = p("Im Vordergrund halten", #selector(vorneUmschalten(_:)), "t", [.command, .shift])
        v.state = fenster.level == .floating ? .on : .off
        unter("Fenster", [
            p("Im Dock ablegen", #selector(NSWindow.performMiniaturize(_:)), "m"),
            p("Schließen", #selector(NSWindow.performClose(_:)), "w"), .separator(), v])
        return haupt
    }
    func js(_ s: String) { fenster.makeKeyAndOrderFront(nil); web.evaluateJavaScript(s) }
    @objc func zeige(_ i: NSMenuItem) { js("closeDetail(); zeigeAnsicht('\(i.representedObject as! String)')") }
    @objc func suche() { js("document.getElementById('q').focus(); document.getElementById('q').select()"); fenster.makeFirstResponder(web) }
    @objc func aktualisiere() { js("doRefresh(true); 0") }
    @objc func groesser() { web.pageZoom = min(2, web.pageZoom + 0.1) }
    @objc func kleiner() { web.pageZoom = max(0.6, web.pageZoom - 0.1) }
    @objc func normal() { web.pageZoom = 1 }
    func vorne(_ an: Bool) { fenster.level = an ? .floating : .normal }
    @objc func vorneUmschalten(_ i: NSMenuItem) {
        let an = i.state == .off
        i.state = an ? .on : .off; vorne(an); UserDefaults.standard.set(an, forKey: "vorne")
    }

    // MARK: Navigation

    func webView(_ w: WKWebView, decidePolicyFor a: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        let u = a.request.url
        if a.shouldPerformDownload || u?.scheme == "blob" { return decisionHandler(.download) }
        if eigene(u) || u?.scheme == "about" || a.targetFrame?.isMainFrame == false { return decisionHandler(.allow) }
        if let u, a.navigationType == .linkActivated { extern(u) }
        decisionHandler(.cancel)
    }
    func webView(_ w: WKWebView, createWebViewWith c: WKWebViewConfiguration, for a: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        if let u = a.request.url { extern(u) }
        return nil
    }
    func extern(_ u: URL) { if ["https", "http"].contains(u.scheme) { NSWorkspace.shared.open(u) } }

    func webView(_ w: WKWebView, didFinish n: WKNavigation!) { if eigene(w.url) { neuVersuch?.invalidate(); neuVersuch = nil } }
    func webView(_ w: WKWebView, didFailProvisionalNavigation n: WKNavigation!, withError e: Error) {
        if (e as NSError).code == NSURLErrorCancelled || (e as NSError).domain == "WebKitErrorDomain" { return }
        w.loadHTMLString("""
            <meta charset=utf-8><body style="background:#151920;color:#E9EDF3;font:15px -apple-system;display:grid;place-items:center;height:100vh;margin:0">
            <div style="text-align:center"><b>Keine Verbindung</b><p style="color:#93A0B0">Sobald das Internet wieder da ist, lädt das Cockpit von selbst.</p></div>
            """, baseURL: nil)
        neuVersuch?.invalidate()
        neuVersuch = Timer.scheduledTimer(withTimeInterval: 15, repeats: false) { [weak self] _ in self?.lade() }
    }
    func webViewWebContentProcessDidTerminate(_ w: WKWebView) { lade() }

    // MARK: Dialoge, Dateien

    func webView(_ w: WKWebView, runJavaScriptAlertPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping () -> Void) {
        let a = NSAlert(); a.messageText = t
        a.beginSheetModal(for: fenster) { _ in completionHandler() }
    }
    func webView(_ w: WKWebView, runJavaScriptConfirmPanelWithMessage t: String, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        let a = NSAlert(); a.messageText = t
        a.addButton(withTitle: "OK"); a.addButton(withTitle: "Abbrechen")
        a.beginSheetModal(for: fenster) { completionHandler($0 == .alertFirstButtonReturn) }
    }
    func webView(_ w: WKWebView, runOpenPanelWith p: WKOpenPanelParameters, initiatedByFrame f: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void) {
        let o = NSOpenPanel(); o.allowsMultipleSelection = p.allowsMultipleSelection
        o.beginSheetModal(for: fenster) { completionHandler($0 == .OK ? o.urls : nil) }
    }
    func webView(_ w: WKWebView, navigationAction a: WKNavigationAction, didBecome d: WKDownload) { d.delegate = self }
    func download(_ d: WKDownload, decideDestinationUsing r: URLResponse, suggestedFilename n: String, completionHandler: @escaping (URL?) -> Void) {
        let s = NSSavePanel(); s.nameFieldStringValue = n
        s.beginSheetModal(for: fenster) { a in
            if a == .OK, let u = s.url { try? FileManager.default.removeItem(at: u); completionHandler(u) } else { completionHandler(nil) }
        }
    }
}

let app = NSApplication.shared
let haupt = App()
app.delegate = haupt
app.setActivationPolicy(.regular)
app.run()
