import AppKit
import UserNotifications
import UniformTypeIdentifiers

// The system sees an opaque, short-lived identifier and generic text only.
private typealias Action = @convention(c) (UnsafePointer<CChar>) -> Void
private let office = OfficeMenu()
private let preference = "ConsorsWorkAlerts"
private let explained = "ConsorsBackgroundExplained"

private final class OfficeMenu: NSObject, UNUserNotificationCenterDelegate {
    var callback: Action?
    var testing = false
    var busy = false
    var running = 0
    var count = 0
    var notice = ""
    var lastSent = ""
    var permission = "off"
    var bar: NSStatusItem?
    let progress = NSMenuItem()
    let inbox = NSMenuItem()
    let toggle = NSMenuItem()
    var enabled: Bool { !testing && UserDefaults.standard.bool(forKey: preference) }

    func send(_ action: String) {
        action.withCString { callback?($0) }
    }

    func install() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.variableLength)
        bar = item
        item.button?.image = NSImage(systemSymbolName: "building.2", accessibilityDescription: "Consors 办公室")
        item.button?.imagePosition = .imageLeading
        let menu = NSMenu()
        func entry(_ text: String, _ action: Selector, _ row: NSMenuItem = NSMenuItem()) {
            row.title = text
            row.target = self
            row.action = action
            menu.addItem(row)
        }
        progress.title = "正在连接办公室…"
        menu.addItem(progress)
        entry("查看待办", #selector(openInbox), inbox)
        entry("显示办公室", #selector(show))
        menu.addItem(.separator())
        entry("开启系统通知…", #selector(notifications), toggle)
        entry("桌面设置…", #selector(settings))
        menu.addItem(.separator())
        entry("退出 Consors…", #selector(quit))
        item.menu = menu
        let center = NSWorkspace.shared.notificationCenter
        center.addObserver(self, selector: #selector(wake), name: NSWorkspace.didWakeNotification, object: nil)
        if !testing {
            NotificationCenter.default.addObserver(self, selector: #selector(activated),
                name: NSApplication.didBecomeActiveNotification, object: nil)
            UNUserNotificationCenter.current().delegate = self
            refresh()
        }
    }

    @objc func show() { send("show") }
    @objc func openInbox() { send("latest") }
    @objc func settings() { send("settings") }
    @objc func quit() { send("quit") }
    @objc func activated() { if enabled { refresh() } }
    @objc func wake() { send("wake"); refresh() }

    func status(_ value: String) {
        permission = value
        toggle.title = enabled ? "关闭系统通知" : "开启系统通知…"
        if value == "denied" { toggle.title = "通知被系统关闭 · 重新检查…" }
        if value == "error" { toggle.title = "通知发送失败 · 查看说明…" }
        toggle.isEnabled = value != "asking"
        send("preferences")
    }

    func refresh() {
        guard enabled else { return status("off") }
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            DispatchQueue.main.async {
                guard self.enabled else { return }
                self.status(settings.authorizationStatus == .authorized ? "on" : "denied")
            }
        }
    }

    @objc func notifications() {
        guard !testing, permission != "asking" else { return }
        if enabled && permission != "denied" && permission != "error" {
            UserDefaults.standard.set(false, forKey: preference)
            clear()
            status("off")
            return
        }
        if enabled { UserDefaults.standard.set(false, forKey: preference) }
        status("asking")
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound]) { allowed, error in
            DispatchQueue.main.async {
                UserDefaults.standard.set(allowed, forKey: preference)
                self.status(allowed ? "on" : error != nil ? "error" : "denied")
                if !allowed { self.settings() }
            }
        }
    }

    func clear() {
        if !testing && !notice.isEmpty {
            let center = UNUserNotificationCenter.current()
            center.removePendingNotificationRequests(withIdentifiers: [notice])
            center.removeDeliveredNotifications(withIdentifiers: [notice])
        }
    }

    func update(_ pending: Int, _ active: Int, _ token: String) {
        let online = pending >= 0
        count = max(0, pending)
        running = active
        progress.title = online ? "当前公司 · \(active) 项运行中" : "工作状态暂不可用"
        inbox.title = count > 0 ? "查看最新待办（\(count)）" : "查看工作状态"
        bar?.button?.title = online ? (count == 0 ? "" : " \(count)") : " !"
        bar?.button?.toolTip = "Consors · " + progress.title + (online ? " · \(count) 项待办" : "")
        guard token != notice else { return }
        clear()
        notice = token
        guard enabled, permission == "on", !token.isEmpty, token != lastSent else { return }
        lastSent = token
        let content = UNMutableNotificationContent()
        content.title = "Consors"
        content.body = "有新的工作需要你查看。"
        content.sound = .default
        let request = UNNotificationRequest(identifier: token, content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if error != nil {
                DispatchQueue.main.async { if self.enabled { self.status("error") } }
            }
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification,
                                withCompletionHandler completion: @escaping (UNNotificationPresentationOptions) -> Void) {
        DispatchQueue.main.async { completion(self.enabled ? [.banner, .sound] : []) }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
                                withCompletionHandler completion: @escaping () -> Void) {
        DispatchQueue.main.async {
            defer { completion() }
            guard self.enabled, response.actionIdentifier == UNNotificationDefaultActionIdentifier,
                  let token = UUID(uuidString: response.notification.request.identifier) else { return }
            self.send(token.uuidString.lowercased())
        }
    }

    func confirm(_ exiting: Bool) {
        guard !busy else { return }
        if testing || (!exiting && UserDefaults.standard.bool(forKey: explained)) {
            return send(exiting ? "exit" : "hide")
        }
        busy = true
        DispatchQueue.main.async {
            defer { self.busy = false }
            NSApp.activate(ignoringOtherApps: true)
            let prompt = NSAlert()
            prompt.messageText = exiting ? "完全退出 Consors？" : "关窗后，工作会继续"
            let active = self.running > 0 ? "当前公司有 \(self.running) 项工作正在运行。" : ""
            prompt.informativeText = exiting
                ? active + "退出将停止本应用的服务，可能中断其他公司的工作或丢失未提交的草稿。再次启动后请先核对原单和费用。"
                : "Mac 保持唤醒时，已授权并由服务接收的工作可能继续计费。草稿不会自动提交，待确认的操作仍需你处理。从菜单栏的楼宇图标返回，或按 ⌘Q 完全退出。"
            prompt.addButton(withTitle: exiting ? "继续运行" : "收起到菜单栏")
            prompt.addButton(withTitle: exiting ? "完全退出" : "取消")
            prompt.buttons[exiting ? 0 : 1].keyEquivalent = "\u{1b}"
            let first = prompt.runModal() == .alertFirstButtonReturn
            guard first != exiting else { return }
            if !exiting { UserDefaults.standard.set(true, forKey: explained) }
            self.send(exiting ? "exit" : "hide")
        }
    }
}

@_cdecl("office_install")
func install(_ test: Bool, _ callback: @escaping @convention(c) (UnsafePointer<CChar>) -> Void) {
    office.callback = callback
    office.testing = test
    office.install()
}

@_cdecl("office_upgrade")
func confirmUpgrade() -> Bool {
    guard !office.testing else { return false }
    let prompt = NSAlert()
    prompt.messageText = "备份工作区并安装新版？"
    prompt.informativeText = "请先保存草稿。升级将退出并重新打开 Consors。若有工作运行、定时计划或备份失败，将保留当前版本。"
    prompt.addButton(withTitle: "稍后")
    prompt.addButton(withTitle: "备份并重启")
    return prompt.runModal() == .alertSecondButtonReturn
}

@_cdecl("office_confirm")
func confirm(_ exit: Bool) { office.confirm(exit) }

@_cdecl("office_status")
func update(_ pending: Int32, _ active: Int32, _ token: UnsafePointer<CChar>) {
    office.update(Int(pending), Int(active), String(cString: token))
}

@_cdecl("office_settings")
func settings(_ change: Bool) -> Int32 {
    if change { office.notifications() }
    switch office.permission {
    case "asking": return 1
    case "on": return 2
    case "denied": return 3
    case "error": return 4
    default: return 0
    }
}

@_cdecl("office_probe")
func probe() -> Bool {
    guard office.testing, office.count == 1, office.bar?.button?.title == " 1",
          let menu = office.bar?.menu, !office.notice.isEmpty else { return false }
    menu.performActionForItem(at: menu.index(of: office.inbox))
    return true
}

@_cdecl("office_save")
func save(_ name: UnsafePointer<CChar>, _ bytes: UnsafePointer<UInt8>, _ size: Int,
          _ testPath: UnsafePointer<CChar>?) -> Int32 {
    guard !office.busy else { return -1 }
    office.busy = true
    defer { office.busy = false }
    let url: URL
    if let path = testPath, office.testing {
        url = URL(fileURLWithPath: String(cString: path))
    } else {
        let panel = NSSavePanel()
        panel.nameFieldStringValue = String(cString: name)
        panel.allowedContentTypes = [UTType(filenameExtension: "md") ?? .plainText]
        panel.isExtensionHidden = false
        panel.canCreateDirectories = true
        panel.message = "保存 Markdown 副本，不改变原单的验收状态。"
        guard panel.runModal() == .OK, let location = panel.url else { return 0 }
        url = location
    }
    guard url.isFileURL, url.pathExtension.lowercased() == "md" else { return -1 }
    do {
        if FileManager.default.fileExists(atPath: url.path) {
            let attrs = try FileManager.default.attributesOfItem(atPath: url.path)
            guard attrs[.type] as? FileAttributeType == .typeRegular else { return -1 }
        }
        try Data(bytes: bytes, count: size).write(to: url, options: .atomic)
        return 1
    } catch { return -1 }
}
