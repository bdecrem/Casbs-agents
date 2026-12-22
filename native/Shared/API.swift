import Foundation

/// The Workshop's server (casbs.ola.cx), as its own site uses it: the session is the site's own cookie,
/// set by its sign-in form and kept in the shared cookie store, so the app's web views are signed in too.
/// Reads come from /api/* (lib/api.mjs on the server); every change is the site's own form, sent with the
/// session's form token (CSRF) and the site's origin, exactly as a browser would send it.
final class WorkshopAPI: @unchecked Sendable {
  static let shared = WorkshopAPI()

  /// casbs.ola.cx, or for checks a local Workshop: launch with `-WorkshopBase http://localhost:4811`.
  let base: URL
  let session: URLSession
  /// the word the server looks for (lib/look.mjs isApp) to leave its sidebar out of the pages the app shows
  static let appWord = "TheWorkshopApp/\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0")"
  var csrf = ""

  init() {
    let given = UserDefaults.standard.string(forKey: "WorkshopBase") ?? ProcessInfo.processInfo.environment["WORKSHOP_BASE"]
    base = URL(string: given ?? "https://casbs.ola.cx")!
    let c = URLSessionConfiguration.default
    c.httpCookieStorage = .shared
    c.httpCookieAcceptPolicy = .always
    c.httpShouldSetCookies = true
    c.requestCachePolicy = .reloadIgnoringLocalCacheData
    c.httpAdditionalHeaders = ["User-Agent": "Workshop \(Self.appWord)"]
    session = URLSession(configuration: c)
  }

  var origin: String {
    var s = "\(base.scheme ?? "https")://\(base.host ?? "")"
    if let p = base.port { s += ":\(p)" }
    return s
  }

  func url(_ path: String) -> URL { URL(string: path, relativeTo: base)!.absoluteURL }

  enum Failure: LocalizedError {
    case signedOut, notFound, server(Int, String), offline(String)
    var errorDescription: String? {
      switch self {
      case .signedOut: return "You are signed out. Sign in again."
      case .notFound: return "This is not there any more, or it is not shared with you."
      case .server(let code, let text): return text.isEmpty ? "Workshop answered with an error (\(code)). Try again in a moment." : text
      case .offline(let why): return "Workshop cannot be reached: \(why)"
      }
    }
  }

  /// GET a JSON answer from /api/...
  func get<T: Decodable>(_ path: String, as t: T.Type) async throws -> T { try await getWithData(path, as: t).0 }

  /// the same, with the answer's bytes (kept to show the list at once on the next start)
  func getWithData<T: Decodable>(_ path: String, as: T.Type) async throws -> (T, Data) {
    if Demo.on {
      guard let data = Demo.answer(path) else { throw Failure.notFound }
      return (try JSONDecoder().decode(T.self, from: data), data)
    }
    var r = URLRequest(url: url(path))
    r.setValue("application/json", forHTTPHeaderField: "Accept")
    let (data, resp) = try await send(r)
    // a signed-in address asked while signed out is sent to the sign-in page
    if resp.url?.path == "/signin" { throw Failure.signedOut }
    try check(resp, data)
    return (try JSONDecoder().decode(T.self, from: data), data)
  }

  /// a file of the site's (a spreadsheet), saved under the name the site gives it
  func download(_ path: String) async throws -> URL {
    if Demo.on { throw Failure.offline("made-up data") }
    let (data, resp) = try await send(URLRequest(url: url(path)))
    if resp.url?.path == "/signin" { throw Failure.signedOut }
    try check(resp, data)
    let to = SavedFile.place(resp.suggestedFilename ?? "download")
    try data.write(to: to)
    return to
  }

  /// POST one of the site's forms. `json` asks for the site's JSON answer ({ url }) where it gives one.
  @discardableResult
  func post(_ path: String, _ fields: [(String, String)], json: Bool = true) async throws -> (Data, HTTPURLResponse) {
    if Demo.on { throw Failure.offline("made-up data") }
    var r = URLRequest(url: url(path))
    r.httpMethod = "POST"
    r.setValue(origin, forHTTPHeaderField: "Origin")
    r.setValue("application/x-www-form-urlencoded; charset=utf-8", forHTTPHeaderField: "Content-Type")
    if json { r.setValue("application/json", forHTTPHeaderField: "Accept") }
    r.httpBody = Self.form([("csrf", csrf)] + fields).data(using: .utf8)
    let (data, resp) = try await send(r)
    if resp.statusCode == 403 { throw Failure.signedOut }
    if resp.statusCode >= 400, let said = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String {
      throw Failure.server(resp.statusCode, said)
    }
    try check(resp, data)
    return (data, resp)
  }

  /// one part of an upload: the raw bytes, with the form token in a header (the site's upload in parts)
  func postPart(_ path: String, _ bytes: Data) async throws -> Data {
    var r = URLRequest(url: url(path))
    r.httpMethod = "POST"
    r.setValue(origin, forHTTPHeaderField: "Origin")
    r.setValue(csrf, forHTTPHeaderField: "X-CSRF-Token")
    r.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
    r.setValue("application/json", forHTTPHeaderField: "Accept")
    r.httpBody = bytes
    let (data, resp) = try await send(r)
    if resp.statusCode >= 400 {
      let said = (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["error"] as? String
      throw Failure.server(resp.statusCode, said ?? "")
    }
    return data
  }

  /// where a POST answered with { url } wants to go next
  static func nextURL(_ data: Data) -> String? {
    (try? JSONSerialization.jsonObject(with: data) as? [String: Any])?["url"] as? String
  }

  private func send(_ r: URLRequest) async throws -> (Data, HTTPURLResponse) {
    do {
      let (data, resp) = try await session.data(for: r)
      guard let h = resp as? HTTPURLResponse else { throw Failure.offline("no answer") }
      return (data, h)
    } catch let e as Failure { throw e } catch { throw Failure.offline(error.localizedDescription) }
  }

  private func check(_ resp: HTTPURLResponse, _ data: Data) throws {
    switch resp.statusCode {
    case 200..<400: return
    case 404: throw Failure.notFound
    default:
      // the site's error pages say what went wrong in their first paragraph
      let html = String(data: data, encoding: .utf8) ?? ""
      throw Failure.server(resp.statusCode, Self.firstParagraph(html))
    }
  }

  static func firstParagraph(_ html: String) -> String {
    guard let a = html.range(of: "<main"), let p = html.range(of: "<p", range: a.upperBound..<html.endIndex),
          let gt = html.range(of: ">", range: p.upperBound..<html.endIndex),
          let end = html.range(of: "</p>", range: gt.upperBound..<html.endIndex) else { return "" }
    return String(html[gt.upperBound..<end.lowerBound]).replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression).unescapedHTML
  }

  static func form(_ fields: [(String, String)]) -> String {
    var allowed = CharacterSet.alphanumerics
    allowed.insert(charactersIn: "-._*")
    return fields.map { k, v in
      let ev = v.addingPercentEncoding(withAllowedCharacters: allowed)?.replacingOccurrences(of: "%20", with: "+") ?? ""
      return "\(k)=\(ev)"
    }.joined(separator: "&")
  }

  func cookies() -> [HTTPCookie] { HTTPCookieStorage.shared.cookies(for: base) ?? [] }
  func forgetCookies() { for c in cookies() { HTTPCookieStorage.shared.deleteCookie(c) } }
}

extension String {
  var unescapedHTML: String {
    replacingOccurrences(of: "&amp;", with: "&").replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">")
      .replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&#39;", with: "'").replacingOccurrences(of: "&#x27;", with: "'")
  }
}
