import CryptoKit
// All trust anchors are set at build time. A web page cannot specify a URL,
// key, filename, installer arguments or the text of a notification.
import Foundation

enum DeskError: String, Error, LocalizedError {
  case config = "更新源未配置或格式无效。"
  case release = "更新清单、版本或下载地址无效。"
  case signature = "更新签名不匹配，已停止。"
  case downgrade = "更新版本过旧，已阻止回退。"
  case content = "内容长度或摘要校验失败。"
  case request = "无法安全下载，请检查更新站点。"
  case apple = "安装包没有通过系统的签名与安装评估。"
  case page = "内置工作台校验失败，请重新取得完整客户端。"
  case check = "客户端自检失败。"
  var errorDescription: String? { rawValue }
}

func digest62(_ data: Data) -> String {
  SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
}

private func matches(_ value: String, _ pattern: String) -> Bool {
  value.range(of: pattern, options: .regularExpression).map {
    $0 == value.startIndex..<value.endIndex
  } ?? false
}

private func numbers(_ value: String) throws -> [Int] {
  guard matches(value, #"^(?:0|[1-9][0-9]{0,6})(?:\.(?:0|[1-9][0-9]{0,6})){2}$"#) else {
    throw DeskError.release
  }
  return value.split(separator: ".").compactMap { Int($0) }
}

private func newer62(_ proposed: String, than installed: String) throws -> Bool {
  let version = try numbers(proposed)
  let local = try numbers(installed)
  if local == version { return false }
  guard local.lexicographicallyPrecedes(version) else { throw DeskError.downgrade }
  return true
}

private func trustedURL(_ text: String, _ ext: String) throws -> URL {
  guard text.utf8.count <= 1024, matches(text, #"^https://[a-z0-9.-]+/[a-zA-Z0-9._/-]+$"#),
    text.hasSuffix("." + ext), let url = URL(string: text), url.host?.isEmpty == false,
    !url.pathComponents.contains(".."), !url.pathComponents.contains(".")
  else { throw DeskError.release }
  return url
}

struct Release62: Codable {
  let version: String
  let url: String
  let size: Int
  let sha256: String
  let signature: String
  var payload: Data {
    Data(["Consors-macOS-v1", version, url, String(size), sha256].joined(separator: "\n").utf8)
  }

  // Require exactly the complete, signed bytes before offering Installer.
  func verifyPackage(_ data: Data) throws {
    guard data.count == size, digest62(data) == sha256 else { throw DeskError.content }
  }
}

struct Channel62 {
  let manifest: URL
  private let key: Curve25519.Signing.PublicKey
  init(_ src: String, _ base64: String) throws {
    manifest = try trustedURL(src, "json")
    guard let raw = Data(base64Encoded: base64), raw.count == 32, raw.contains(where: { $0 != 0 })
    else { throw DeskError.config }
    key = try Curve25519.Signing.PublicKey(rawRepresentation: raw)
  }

  func verify(_ data: Data, installed: String) throws -> Release62? {
    guard data.count <= 16384,
      let candidate = try? JSONDecoder().decode(Release62.self, from: data),
      candidate.size > 0, candidate.size <= 64 * 1024 * 1024,
      matches(candidate.sha256, #"^[a-f0-9]{64}$"#),
      let signature = Data(base64Encoded: candidate.signature), signature.count == 64,
      try trustedURL(candidate.url, "pkg").host == manifest.host
    else { throw DeskError.release }
    guard key.isValidSignature(signature, for: candidate.payload) else { throw DeskError.signature }
    return try newer62(candidate.version, than: installed) ? candidate : nil
  }
}

// Never follow redirects or store cookies. A serial delegate bounds all
// received bytes, including unknown/chunked and compressed response sizes.
private final class Fetch62: NSObject, URLSessionDataDelegate, @unchecked Sendable {
  let address: URL
  let limit: Int
  let finish: (Result<Data, Error>) -> Void
  private var body = Data()
  private var valid = false
  init(_ url: URL, limit: Int, finish: @escaping (Result<Data, Error>) -> Void) {
    self.address = url
    self.limit = limit
    self.finish = finish
  }
  func start() {
    let conf = URLSessionConfiguration.ephemeral
    conf.httpShouldSetCookies = false
    conf.urlCredentialStorage = nil
    conf.urlCache = nil
    conf.timeoutIntervalForRequest = 20
    conf.timeoutIntervalForResource = 120
    URLSession(configuration: conf, delegate: self, delegateQueue: nil).dataTask(with: address)
      .resume()
  }
  func urlSession(
    _ session: URLSession, task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
  }
  func urlSession(
    _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    valid =
      response.url == address && (response as? HTTPURLResponse)?.statusCode == 200
      && response.expectedContentLength <= Int64(limit)
    completionHandler(valid ? .allow : .cancel)
  }
  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    guard valid, data.count <= limit - body.count else {
      valid = false
      dataTask.cancel()
      return
    }
    body.append(data)
  }
  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    session.finishTasksAndInvalidate()
    if valid && error == nil { finish(.success(body)) } else { finish(.failure(DeskError.request)) }
  }
}

extension Channel62 {
  func check(_ installed: String, completion: @escaping (Result<Release62?, Error>) -> Void) {
    Fetch62(manifest, limit: 16384) { result in
      let next = Result { try verify(result.get(), installed: installed) }
      DispatchQueue.main.async { completion(next) }
    }.start()
  }
  func fetch(_ release: Release62, completion: @escaping (Result<URL, Error>) -> Void) {
    guard let url = try? trustedURL(release.url, "pkg"), url.host == manifest.host else {
      completion(.failure(DeskError.release))
      return
    }
    Fetch62(url, limit: release.size) { result in
      let saved = Result<URL, Error> {
        let bytes = try result.get()
        try release.verifyPackage(bytes)
        let fm = FileManager.default
        let dir = fm.temporaryDirectory.appendingPathComponent(UUID().uuidString, isDirectory: true)
        try fm.createDirectory(
          at: dir, withIntermediateDirectories: false, attributes: [.posixPermissions: 0o700])
        let file = dir.appendingPathComponent("Consors-" + release.version + ".pkg")
        do {
          try bytes.write(to: file, options: .withoutOverwriting)
          for (command, args) in [
            ("/usr/sbin/pkgutil", ["--check-signature"]),
            ("/usr/sbin/spctl", ["--assess", "--type", "install"]),
          ] {
            let proc = Process()
            proc.executableURL = URL(fileURLWithPath: command)
            proc.arguments = args + [file.path]
            proc.standardOutput = FileHandle.nullDevice
            proc.standardError = FileHandle.nullDevice
            try proc.run()
            proc.waitUntilExit()
            guard proc.terminationStatus == 0 else { throw DeskError.apple }
          }
          return file
        } catch {
          try? fm.removeItem(at: dir)
          throw error
        }
      }
      DispatchQueue.main.async { completion(saved) }
    }.start()
  }
}

func testUpdates62() throws {
  // RFC 8032, section 7.1, test 1. Public key and signature only.
  let pub = "11qYAYKxCrfVS/7TyWQHOg7hcvPapiMlrwIaaPcHURo="
  let sig =
    "5VZDAMNgrHKQhuLMgG6CioSHfx645dl02HPgZSJJAVVfuIIVkKM7rMYeOXAc+bRr0lv18FlbviRlUUFDjnoQCw=="
  let k = try Curve25519.Signing.PublicKey(rawRepresentation: Data(base64Encoded: pub)!)
  let signature = Data(base64Encoded: sig)!
  let bytes = Data("abc".utf8)
  let release = Release62(
    version: "0.63.0", url: "https://updates.invalid/Consors.pkg", size: 3,
    sha256: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", signature: sig)
  let channel = try Channel62("https://updates.invalid/feed.json", pub)
  guard k.isValidSignature(signature, for: Data()), !k.isValidSignature(signature, for: bytes),
    try newer62("0.10.0", than: "0.9.9"), try !newer62("0.10.0", than: "0.10.0"),
    (try? numbers("1.01.0")) == nil
  else { throw DeskError.check }
  do {
    _ = try newer62("0.99.99", than: "1.0.0")
    throw DeskError.check
  } catch DeskError.downgrade {}
  for bad in [
    "http://example.invalid/a.json", "https://a@b.invalid/a.json", "https://b.invalid/../a.json",
    "file:///tmp/a.json", "https://example.invalid/a.json?q=1",
  ] {
    if (try? Channel62(bad, pub)) != nil { throw DeskError.check }
  }
  try release.verifyPackage(bytes)
  for invalid in [Data("abcx".utf8), Data("xyz".utf8)] {
    do {
      try release.verifyPackage(invalid)
      throw DeskError.check
    } catch DeskError.content {}
  }
  do {
    _ = try channel.verify(JSONEncoder().encode(release), installed: "0.62.0")
    throw DeskError.check
  } catch DeskError.signature {}
}
