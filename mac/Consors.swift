import AppKit
import UserNotifications
@preconcurrency import WebKit

private let serviceURL = URL(string: "http://127.0.0.1:4399/")!

private struct Resources {
  let page: URL
  let version: String
  let channel: Channel62?
  init() throws {
    let bundle = Bundle.main
    func value(_ key: String) -> String {
      bundle.object(forInfoDictionaryKey: key) as? String ?? ""
    }
    let v = value("CFBundleShortVersionString")
    guard !v.isEmpty, let html = bundle.url(forResource: "Consors", withExtension: "html"),
      let bytes = try? Data(contentsOf: html),
      digest62(bytes) == value("ConsorsDeskSHA256"),
      String(decoding: bytes.prefix(4096), as: UTF8.self).contains(
        "<meta name=\"consors-version\" content=\"" + v + "\">")
    else { throw DeskError.page }
    version = v
    page = html
    let feed = value("ConsorsFeedURL")
    let key = value("ConsorsReleaseKey")
    channel = feed.isEmpty && key.isEmpty ? nil : try Channel62(feed, key)
  }
}

private func accepts62(_ url: URL?, page: URL, service: Bool) -> Bool {
  guard let url = url else { return false }
  return service
    ? url.absoluteString == serviceURL.absoluteString
    : url.isFileURL && url.absoluteString == page.absoluteString
}
// A service can ask the person at the Mac to perform one fixed action.
// It never receives a script handler, native state or arbitrary input/output.
private enum Review62: String {
  case enable = "ConsorsReview/1/enable"
  case disable = "ConsorsReview/1/disable"
  case test = "ConsorsReview/1/test"
  case update = "ConsorsReview/1/update"
  case hide = "ConsorsReview/1/hide"
  var label: String {
    switch self {
    case .enable: return "开启离线工作台未读提醒"
    case .disable: return "关闭离线工作台未读提醒"
    case .test: return "发送一条固定的测试提醒"
    case .update: return "检查客户端签名更新"
    case .hide: return "收起当前服务窗口到菜单栏"
    }
  }
}
private func review62(_ request: String, _ text: String?, main: Bool, url: URL?) -> Review62? {
  guard main, url?.absoluteString == serviceURL.absoluteString, text?.isEmpty != false
  else { return nil }
  return Review62(rawValue: request)
}
private func safeFile62(_ filename: String) -> String {
  let name = (filename as NSString).lastPathComponent
  let ext = (name as NSString).pathExtension.lowercased()
  let allowed = [
    "txt", "md", "json", "csv", "pdf", "png", "jpg", "jpeg", "webp", "docx", "xlsx", "pptx", "zip",
    "ics", "html",
  ]
  if !allowed.contains(ext) || name.utf8.count > 210 || name.hasPrefix(".")
    || name.range(of: #"[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069:]"#, options: .regularExpression)
      != nil
  {
    return "Consors.txt"
  }
  return name
}

@main
private struct Main {
  @MainActor static func main() {
    do {
      let resources = try Resources()
      if CommandLine.arguments.contains("--self-test") {
        try testUpdates62()
        guard accepts62(resources.page, page: resources.page, service: false),
          accepts62(serviceURL, page: resources.page, service: true),
          !accepts62(serviceURL, page: resources.page, service: false),
          !accepts62(
            URL(string: "http://127.0.0.1:4399/other"), page: resources.page, service: true),
          !accepts62(URL(string: "file:///tmp/Consors.html"), page: resources.page, service: false),
          review62("ConsorsReview/1/enable", "", main: true, url: serviceURL) == .enable,
          review62("ConsorsReview/1/enable", nil, main: false, url: serviceURL) == nil,
          review62("ConsorsReview/1/test", nil, main: true, url: resources.page) == nil,
          review62("ConsorsReview/1/status", "", main: true, url: serviceURL) == nil,
          review62("ConsorsReview/1/update", "url", main: true, url: serviceURL) == nil,
          safeFile62("../清单.xlsx") == "清单.xlsx", safeFile62("a.command") == "Consors.txt"
        else { throw DeskError.check }
        print("Consors " + resources.version + " · 桌面资源与来源隔离、版本、签名和包摘要自检通过")
        return
      }
      let app = NSApplication.shared
      let client = Client(resources)
      app.setActivationPolicy(.regular)
      app.delegate = client
      withExtendedLifetime(client) { app.run() }
    } catch {
      FileHandle.standardError.write(Data((error.localizedDescription + "\n").utf8))
      exit(1)
    }
  }
}

@MainActor
private final class Client: NSObject, NSApplicationDelegate, NSWindowDelegate, WKNavigationDelegate,
  WKUIDelegate, WKDownloadDelegate, WKScriptMessageHandlerWithReply,
  UNUserNotificationCenterDelegate
{
  private let resources: Resources
  private let checkingWindow = CommandLine.arguments.contains("--window-self-test")
  private var tray: NSStatusItem!
  private var office: NSWindow!
  private var offline: WKWebView!
  private var station: NSWindow?
  private var service: WKWebView?
  private var notificationMenu: NSMenuItem!
  private var requestingReview = false
  private var inFlight = false
  private var checking = false
  private var previousUnread: Int?
  private var lastAlert = Date.distantPast
  private var notified: Bool {
    get { UserDefaults.standard.bool(forKey: "unreadNotices") }
    set {
      UserDefaults.standard.set(newValue, forKey: "unreadNotices")
      previousUnread = nil
      notificationMenu.state = newValue ? .on : .off
    }
  }
  init(_ files: Resources) {
    resources = files
    super.init()
  }

  func applicationDidFinishLaunching(_ notification: Notification) {
    if !checkingWindow { UNUserNotificationCenter.current().delegate = self }
    let main = NSMenu()
    let actions = NSMenu(title: "Consors")
    let app = main.addItem(withTitle: "Consors", action: nil, keyEquivalent: "")
    app.submenu = actions
    actions.addItem(
      withTitle: "关于 Consors", action: #selector(NSApplication.orderFrontStandardAboutPanel(_:)),
      keyEquivalent: "")
    actions.addItem(
      withTitle: "隐藏 Consors", action: #selector(NSApplication.hide(_:)), keyEquivalent: "h")
    actions.addItem(
      withTitle: "关闭窗口并留在菜单栏", action: #selector(NSWindow.performClose(_:)), keyEquivalent: "w")
    actions.addItem(
      withTitle: "退出 Consors", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q")
    let edit = NSMenu(title: "编辑")
    main.addItem(withTitle: "编辑", action: nil, keyEquivalent: "").submenu = edit
    for (title, key) in [("撤销", "z"), ("剪切", "x"), ("复制", "c"), ("粘贴", "v"), ("全选", "a")] {
      let selector = ["z": "undo:", "x": "cut:", "c": "copy:", "v": "paste:", "a": "selectAll:"][
        key]!
      edit.addItem(withTitle: title, action: NSSelectorFromString(selector), keyEquivalent: key)
    }
    NSApp.mainMenu = main
    let menu = NSMenu()
    func item(_ name: String, _ action: Selector) -> NSMenuItem {
      let m = menu.addItem(withTitle: name, action: action, keyEquivalent: "")
      m.target = self
      return m
    }
    _ = item("显示离线工作台", #selector(showDesk))
    _ = item("连接本机服务…", #selector(showService))
    menu.addItem(.separator())
    notificationMenu = item("离线工作台未读提醒", #selector(toggleAlerts))
    notificationMenu.state = !checkingWindow && notified ? .on : .off
    _ = item("检查更新…", #selector(checkNow))
    menu.addItem(.separator())
    _ = item("退出 Consors", #selector(quit))
    tray = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
    tray.button?.image = NSImage(
      systemSymbolName: "building.2.fill", accessibilityDescription: "Consors")
    tray.button?.toolTip = "Consors · " + resources.version
    tray.menu = menu
    office = makeWindow("Consors · 离线工作台", local: true)
    offline.loadFileURL(resources.page, allowingReadAccessTo: resources.page)
    showDesk()
    if checkingWindow {
      // Observe the actual menu and WebKit view without a persistent profile,
      // notification requests, a service connection or an update check.
      menu.autoenablesItems = false
      for entry in menu.items { entry.isEnabled = entry.action == #selector(showDesk) }
      DispatchQueue.main.asyncAfter(deadline: .now() + 25) { [self] in
        failWindowCheck("等待页面加载超时")
      }
      return
    }
    Timer.scheduledTimer(
      timeInterval: 15, target: self, selector: #selector(poll), userInfo: nil, repeats: true
    ).tolerance = 3
    if resources.channel != nil {
      Timer.scheduledTimer(
        timeInterval: 3600, target: self, selector: #selector(autoCheck), userInfo: nil,
        repeats: true
      ).tolerance = 120
      autoCheck()
    }
  }

  private func makeWindow(_ title: String, local: Bool) -> NSWindow {
    let cfg = WKWebViewConfiguration()
    cfg.preferences.javaScriptCanOpenWindowsAutomatically = false
    if local {
      if checkingWindow {
        cfg.websiteDataStore = .nonPersistent()
      } else {
        cfg.userContentController.addScriptMessageHandler(self, contentWorld: .page, name: "consors")
      }
    } else {
      // No script handlers or shared cookies for a process listening on localhost.
      cfg.websiteDataStore = WKWebsiteDataStore.nonPersistent()
      cfg.applicationNameForUserAgent = "ConsorsService/" + resources.version + " ConsorsReview/1"
    }
    let web = WKWebView(frame: .zero, configuration: cfg)
    web.navigationDelegate = self
    web.uiDelegate = self
    if local { offline = web } else { service = web }
    let win = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 1160, height: 760),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
    )
    win.minSize = NSSize(width: 680, height: 480)
    win.title = title
    win.contentView = web
    win.delegate = self
    win.isReleasedWhenClosed = false
    if !checkingWindow { win.setFrameAutosaveName(local ? "ConsorsOffice" : "ConsorsStation") }
    win.center()
    return win
  }
  private func failWindowCheck(_ message: String) -> Never {
    FileHandle.standardError.write(Data(("窗口自检失败，" + message + "\n").utf8))
    exit(1)
  }

  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    guard checkingWindow, webView === offline else { return }
    // Navigation can complete before React's first render.
    checkWindow(attempts: 60)
  }

  private func checkWindow(attempts: Int) {
    offline.evaluateJavaScript("Boolean(document.querySelector('#root > *'))") { [self] value, error in
      guard error == nil else { failWindowCheck("无法读取内置页面") }
      guard value as? Bool == true else {
        guard attempts > 0 else { failWindowCheck("内置页面未渲染") }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [self] in
          checkWindow(attempts: attempts - 1)
        }
        return
      }
      guard office.isVisible, accepts62(offline.url, page: resources.page, service: false)
      else { failWindowCheck("离线工作台未显示") }
      guard let menu = tray.menu,
        let index = menu.items.firstIndex(where: { $0.action == #selector(showDesk) })
      else { failWindowCheck("缺少菜单项") }
      office.performClose(nil)
      guard !office.isVisible else { failWindowCheck("窗口未隐藏") }
      menu.performActionForItem(at: index)
      guard office.isVisible, office.contentView === offline, !offline.isLoading
      else { failWindowCheck("菜单未恢复原工作台") }
      print("Consors · 离线窗口已加载，关闭后通过菜单栏恢复同一页面。")
      NSApp.terminate(nil)
    }
  }

  func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool { false }
  func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool
  {
    if !flag { showDesk() }
    return true
  }
  func windowShouldClose(_ sender: NSWindow) -> Bool {
    sender.orderOut(nil)
    return false
  }
  @objc private func showDesk() {
    office.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
  }
  @objc private func quit() { NSApp.terminate(nil) }
  @objc private func showService() {
    if station == nil {
      guard
        prompt(
          "连接本机服务？",
          "请先启动可信的 Consors 服务。此窗口只连接 127.0.0.1:4399，没有原生桥。提醒、检查更新和收起服务窗口的请求均需在 Mac 上逐次确认。页面存档和登录仅在本次应用运行期间保留，退出前请导出公司。", "连接"
        )
      else { return }
      station = makeWindow("Consors · 本机服务 · 临时会话", local: false)
    }
    station?.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    if service?.url == nil { service?.load(URLRequest(url: serviceURL)) }
  }
  @discardableResult private func prompt(_ title: String, _ text: String, _ yes: String? = nil)
    -> Bool
  {
    let alert = NSAlert()
    alert.messageText = title
    alert.informativeText = text
    alert.addButton(withTitle: yes ?? "知道了")
    if yes != nil { alert.addButton(withTitle: "取消") }
    return alert.runModal() == .alertFirstButtonReturn
  }
  func webView(
    _ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!,
    withError error: Error
  ) {
    guard webView === service, (error as NSError).code != NSURLErrorCancelled else { return }
    station?.orderOut(nil)
    station = nil
    service = nil
    prompt("本机服务未连接", "请先在完整运行包目录执行 make start，再从菜单栏重新连接。")
  }
  func webView(
    _ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
    decisionHandler: @escaping (WKNavigationActionPolicy) -> Void
  ) {
    let url = action.request.url
    if action.shouldPerformDownload && action.sourceFrame.isMainFrame && url?.scheme == "blob" {
      decisionHandler(.download)
      return
    }
    guard action.targetFrame?.isMainFrame == true,
      accepts62(url, page: resources.page, service: webView === service)
    else {
      decisionHandler(.cancel)
      return
    }
    decisionHandler(.allow)
  }
  func webView(
    _ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload
  ) { download.delegate = self }
  func download(
    _ download: WKDownload, decideDestinationUsing response: URLResponse, suggestedFilename: String,
    completionHandler: @escaping (URL?) -> Void
  ) {
    let panel = NSSavePanel()
    panel.nameFieldStringValue = safeFile62(suggestedFilename)
    panel.begin { result in completionHandler(result == .OK ? panel.url : nil) }
  }
  func webView(
    _ webView: WKWebView, runOpenPanelWith params: WKOpenPanelParameters,
    initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping ([URL]?) -> Void
  ) {
    guard frame.isMainFrame else {
      completionHandler(nil)
      return
    }
    let panel = NSOpenPanel()
    panel.canChooseDirectories = false
    panel.allowsMultipleSelection = params.allowsMultipleSelection
    panel.begin { result in completionHandler(result == .OK ? panel.urls : nil) }
  }
  func webView(
    _ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt request: String,
    defaultText: String?, initiatedByFrame frame: WKFrameInfo,
    completionHandler: @escaping (String?) -> Void
  ) {
    guard webView === service, !requestingReview, station?.isKeyWindow == true,
      accepts62(webView.url, page: resources.page, service: true),
      let op = review62(request, defaultText, main: frame.isMainFrame, url: frame.request.url)
    else {
      completionHandler(nil)
      return
    }
    requestingReview = true
    let respond = { [self] (result: String) in
      requestingReview = false
      completionHandler(op.rawValue + "/" + resources.version + "/" + result)
    }
    let alert = NSAlert()
    alert.messageText = "允许本机服务请求以下操作？"
    alert.informativeText = op.label + "。请求来自 127.0.0.1:4399。请仅在本人刚刚发起该操作时允许。"
    alert.addButton(withTitle: "取消")
    alert.addButton(withTitle: "仅允许一次")
    guard alert.runModal() == .alertSecondButtonReturn else {
      respond("cancelled")
      return
    }
    guard webView === service, station?.isVisible == true,
      accepts62(webView.url, page: resources.page, service: true)
    else {
      respond("unconfirmed")
      return
    }
    switch op {
    case .enable, .disable:
      guard !inFlight else { respond("unconfirmed"); return }
      setAlerts(op == .enable) { respond($0 ? "accepted" : "unconfirmed") }
    case .test:
      guard notified else { respond("unconfirmed"); return }
      sendNotice("系统提醒测试。") { respond($0 ? "accepted" : "unconfirmed") }
    case .update:
      guard !checking, resources.channel != nil else { respond("unconfirmed"); return }
      checkNow()
      respond("accepted")
    case .hide:
      station?.orderOut(nil)
      respond("accepted")
    }
  }
  // Single, fixed vocabulary. Only the verified bundled top frame has a bridge.
  func userContentController(
    _ controller: WKUserContentController, didReceive message: WKScriptMessage,
    replyHandler: @escaping (Any?, String?) -> Void
  ) {
    guard message.webView === offline, message.frameInfo.isMainFrame,
      accepts62(offline.url, page: resources.page, service: false),
      let op = message.body as? String
    else {
      replyHandler(nil, "无法确认客户端来源。")
      return
    }
    let respond = { [self] in
      let result: [String: Any] = [
        "version": resources.version, "notifications": notified,
        "updates": resources.channel != nil,
      ]
      replyHandler(result, nil)
    }
    switch op {
    case "status": break
    case "service": showService()
    case "hide": office.orderOut(nil)
    case "notifications":
      setAlerts(!notified) { ok in
        if ok { respond() } else { replyHandler(nil, "提醒未开启。请检查系统通知设置。") }
      }
      return
    case "test":
      guard notified else {
        replyHandler(nil, "请先开启系统提醒。")
        return
      }
      sendNotice(
        "系统提醒测试。", done: { ok in if ok { respond() } else { replyHandler(nil, "发送失败，请检查系统通知设置。") } }
      )
      return
    case "update": checkNow()
    default:
      replyHandler(nil, "无法识别此操作。")
      return
    }
    respond()
  }
  @objc private func toggleAlerts() {
    setAlerts(!notified) { [weak self] ok in if !ok { self?.prompt("提醒未开启", "请检查系统设置中的通知权限。") } }
  }
  private func setAlerts(_ value: Bool, completion: @escaping (Bool) -> Void) {
    if !value {
      notified = false
      completion(true)
      return
    }
    guard !inFlight else {
      completion(false)
      return
    }
    inFlight = true
    UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) {
      ok, error in
      DispatchQueue.main.async {
        self.inFlight = false
        self.notified = ok && error == nil
        completion(self.notified)
      }
    }
  }
  private func sendNotice(_ body: String, done: @escaping (Bool) -> Void = { _ in }) {
    let note = UNMutableNotificationContent()
    note.title = "Consors"
    note.body = body
    note.sound = .default
    UNUserNotificationCenter.current().add(
      UNNotificationRequest(identifier: UUID().uuidString, content: note, trigger: nil)
    ) { error in
      DispatchQueue.main.async { done(error == nil) }
    }
  }
  @objc private func poll() {
    guard notified, accepts62(offline.url, page: resources.page, service: false) else { return }
    let query =
      #"Number(document.querySelector('button[aria-label^="打开消息中心，"]')?.getAttribute('aria-label')?.match(/[0-9]+/)?.[0] ?? -1)"#
    offline.evaluateJavaScript(query) { [weak self] value, _ in
      guard let self = self, self.notified, let count = value as? Int, count >= 0 else { return }
      defer { self.previousUnread = count }
      guard let old = self.previousUnread, count > old,
        Date().timeIntervalSince(self.lastAlert) > 30
      else { return }
      self.lastAlert = Date()
      self.sendNotice("工作台有新的未读消息。")
    }
  }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
    withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
  ) { completionHandler([.banner, .sound]) }
  nonisolated func userNotificationCenter(
    _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
    withCompletionHandler completionHandler: @escaping () -> Void
  ) {
    DispatchQueue.main.async {
      self.showDesk()
      completionHandler()
    }
  }
  @objc private func autoCheck() {
    if let date = UserDefaults.standard.object(forKey: "checkedAt") as? Date,
      Date().timeIntervalSince(date) < 86400
    {
      return
    }
    check(false)
  }
  @objc private func checkNow() { check(true) }
  private func check(_ manual: Bool) {
    guard !checking else {
      if manual { prompt("正在检查更新", "请稍后重试。") }
      return
    }
    guard let channel = resources.channel else {
      if manual { prompt("未配置更新源", "此构建不会联网检查更新。请从可信来源取得新版。") }
      return
    }
    checking = true
    UserDefaults.standard.set(Date(), forKey: "checkedAt")
    channel.check(resources.version) { [self] result in
      do {
        guard let release = try result.get() else {
          checking = false
          if manual { prompt("已是最新版本", "Consors " + resources.version) }
          return
        }
        guard
          prompt(
            "发现新版本 " + release.version,
            "来自 " + (channel.manifest.host ?? "") + " 的签名清单已验证。下载后将再次询问是否打开系统安装器。", "下载并校验")
        else {
          checking = false
          return
        }
        channel.fetch(release) { [self] result in
          defer { checking = false }
          do {
            let file = try result.get()
            guard
              prompt(
                "安装包已通过校验", "请先保存工作。本机服务的临时会话将在退出后清除。是否打开系统安装器安装 " + release.version + "？", "打开安装器")
            else {
              try? FileManager.default.removeItem(at: file)
              return
            }
            try release.verifyPackage(Data(contentsOf: file))
            let installer = URL(fileURLWithPath: "/System/Library/CoreServices/Installer.app")
            NSWorkspace.shared.open(
              [file], withApplicationAt: installer, configuration: NSWorkspace.OpenConfiguration()
            ) { _, error in
              if error != nil { DispatchQueue.main.async { self.prompt("无法打开安装器", "请从可信来源取得新版。") } }
            }
          } catch { prompt("无法安装更新", error.localizedDescription) }
        }
      } catch {
        checking = false
        if manual { prompt("未完成更新", error.localizedDescription) }
      }
    }
  }
}
