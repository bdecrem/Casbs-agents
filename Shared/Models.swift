import Foundation

// What /api/* answers (lib/api.mjs on the server).

struct Me: Decodable {
  var signedIn: Bool
  var csrf: String
  var connected: Bool?
  var user: User?
  var looks: [String: String]?
  var types: [ProjectType]?
  var projects: [ProjectRow]?

  struct User: Decodable { var name: String; var handle: String; var email: String; var look: String; var owner: Bool }
}

struct ProjectType: Decodable, Identifiable, Hashable {
  var key: String
  var label: String
  var what: String
  var ready: Bool
  var conversation: Bool
  var id: String { key }
}

struct ProjectRow: Decodable, Identifiable, Hashable {
  var id: String
  var name: String
  var type: String
  var path: String
  var owner: String
  var mine: Bool
  var members: Int
  var createdAt: String
}

struct ProjectInfo: Decodable {
  var project: Project
  var pages: [Page]
  var conversations: [Conversation]
  var jobs: [Job]
  var question: String
  var plan: String
  var planStatus: String
  var signedBy: String?
  var signedAt: String?

  struct Project: Decodable { var id: String; var name: String; var type: String; var typeLabel: String; var path: String; var ready: Bool; var conversation: Bool; var mine: Bool }
  struct Page: Decodable, Hashable { var label: String; var path: String }
  struct Conversation: Decodable, Identifiable, Hashable { var id: Int; var title: String; var said: Int; var lastAt: String; var answering: Bool }
  struct Job: Decodable, Identifiable, Hashable { var n: Int; var name: String; var state: String; var status: String; var path: String; var id: Int { n } }
}

struct ChatThread: Decodable {
  var id: Int
  var title: String
  var path: String
  var items: [Item]
  var live: Live?
  var connected: Bool
}

struct Live: Decodable, Equatable {
  var by: String
  var parts: [Part]
  struct Part: Decodable, Equatable { var t: String; var d: String }

  var text: String { parts.filter { $0.t == "text" }.map(\.d).joined() }
  var steps: [String] { parts.filter { $0.t == "step" }.map(\.d) }
  var error: String? { parts.last { $0.t == "error" }?.d }
}

struct Step: Decodable, Hashable { var text: String; var title: String?; var href: String? }

struct Proposal: Decodable, Identifiable, Hashable {
  var id: Int
  var kind: String          // source, search (a paper search), key
  var title: String
  var status: String        // proposed, approved, declined
  var decidedBy: String?
  var decidedAt: String?
  var about: String
  var why: String
  var area: String
  var links: [String]
  var service: String?
  var steps: [String]?
}

/// one turn of a conversation, as the page shows it
enum Item: Decodable, Hashable {
  case person(id: Int, who: String, text: String)
  case answer(String)
  case steps([Step])
  case event(String)
  case error(String)
  case proposals([Proposal])
  case made(Made)

  private enum K: String, CodingKey { case t, id, who, text, steps, list }
  init(from d: Decoder) throws {
    let c = try d.container(keyedBy: K.self)
    switch try c.decode(String.self, forKey: .t) {
    case "person": self = .person(id: try c.decode(Int.self, forKey: .id), who: try c.decode(String.self, forKey: .who), text: try c.decode(String.self, forKey: .text))
    case "answer": self = .answer(try c.decode(String.self, forKey: .text))
    case "steps": self = .steps(try c.decode([Step].self, forKey: .steps))
    case "event": self = .event(try c.decode(String.self, forKey: .text))
    case "error": self = .error(try c.decode(String.self, forKey: .text))
    case "proposals": self = .proposals(try c.decode([Proposal].self, forKey: .list))
    case "made": self = .made(try Made(from: d))
    default: self = .event("")
    }
  }
}

/// an output the assistant made, shown where it was made, as on the site: a chart (the server's own SVG), the first
/// rows of a table, or the start of a document or page
struct Made: Decodable, Hashable {
  var id: Int
  var kind: String
  var title: String
  var path: String
  var svg: String?
  var svgNarrow: String?
  var note: String?
  var columns: [String]?
  var rows: [[String]]?
  var more: Int?
  var text: String?
}

/// a page of the site, opened in the app's web view
struct WebRef: Hashable, Identifiable {
  var path: String
  var title: String
  var id: String { path }
}
