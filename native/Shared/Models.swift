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
  /// one part on its own, for the site's owners: under "Advanced project options"
  var part: Bool?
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
  /// a Builder project's own website (/site/<id>), when its switch is on: it opens in the browser
  var website: String?
  /// whether the type has the overview beside its conversation (Researcher; not Reporter); older servers: by type
  var overview: Bool?
  /// the "What is this?" page of the conversation (/help/<key>)
  var help: String?
  /// Reporter's first words before anything is said
  var greeting: String?
  /// the plan's lines the assistant named as steps, by their text, with done, here or todo
  var planSteps: [PlanStep]?
  /// the step the work is at ("step 1 of 5" on the Overview button)
  var step: StepAt?
  /// what "Talk about this" puts in the box (question, plan, change)
  var say: [String: String]?

  struct PlanStep: Decodable, Hashable { var text: String; var rank: Int?; var state: String }
  struct StepAt: Decodable, Hashable { var at: Int; var of: Int }
  var hasOverview: Bool { overview ?? (project.conversation && project.type != "reporter") }

  struct Project: Decodable { var id: String; var name: String; var type: String; var typeLabel: String; var path: String; var ready: Bool; var conversation: Bool; var mine: Bool }
  struct Page: Decodable, Hashable { var label: String; var path: String }
  struct Conversation: Decodable, Identifiable, Hashable { var id: Int; var title: String; var said: Int; var lastAt: String; var answering: Bool; var startedBy: String? }
  struct Job: Decodable, Identifiable, Hashable { var n: Int; var name: String; var state: String; var status: String; var path: String; var id: Int { n } }
}

struct ChatThread: Decodable {
  var id: Int
  var title: String
  var path: String
  var items: [Item]
  var live: Live?
  var connected: Bool
  /// sources still waiting for a decision (the plan's button then says "Approve plan")
  var waiting: Bool?
  /// Reporter: the step the newsletter is at, or its next edition; and what runs in the background (a search for stories)
  struct Line: Decodable, Hashable {
    var text: String; var href: String
    /// the page the step opens: the brief, or the editions
    var page: WebRef { WebRef(path: href, title: href.hasSuffix("/brief") ? "Brief" : "Editions") }
  }
  var `where`: Line?
  var working: Line?
  /// a job is running that reports in the conversation when it ends
  var watch: Bool?
  /// "Waiting for you: 2 sources to approve above", and the proposal it goes to
  struct Ask: Decodable, Hashable { var text: String; var id: Int }
  var asks: Ask?
}

struct Live: Decodable, Equatable {
  var by: String
  var parts: [Part]
  struct Part: Decodable, Equatable { var t: String; var d: String }

  var text: String { parts.filter { $0.t == "text" }.map(\.d).joined() }
  enum Block { case text(String), steps([String]) }
  var blocks: [Block] {
    var out: [Block] = []
    for p in parts {
      if p.t == "step" {
        if case .steps(let had)? = out.last { out[out.count - 1] = .steps(had + [p.d]) } else { out.append(.steps([p.d])) }
      } else if p.t == "text", !p.d.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
        if case .text(let had)? = out.last { out[out.count - 1] = .text(had + p.d) } else { out.append(.text(p.d)) }
      }
    }
    return out
  }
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
  // what the page shows of it (lib/api.mjs proposal)
  var unlocks: String?
  var use: String?
  var link: String?
  /// "Approved by Ada, Dec 17, 2026", "Retired by ...", empty while proposed
  var decided: String?
  var retired: Bool?
  /// where Approve and Decline post: decide + "/approve" or "/decline"
  var decide: String?
  /// a source after collecting: "In the library", "Not collected", ... and why
  var state: String?
  var stateWhy: String?
  var missed: Bool?
  /// a story search (Reporter): its label, the service's name, the query or feed address, the search it replaces
  var label: String?
  var serviceName: String?
  /// a proposed schedule that takes this device's time zone when approved
  var takesZone: Bool?
  /// what the source is, in words: "Studies on PubMed", "Feed from psypost.org"
  var kindWords: String?
  /// a source for stories (Reporter), shown in the table of sources like Researcher's
  var forStories: Bool { kind == "search" && label != nil }
  var query: String?
  var replaces: Int?
  /// a list of addresses to fetch: its sites, ticked one by one, and where the ticked ones are approved
  struct Site: Decodable, Hashable { var field: String; var origin: String; var count: String }
  var sites: [Site]?
  var decideSites: String?
  /// a paper search: what it will do, in words; the muted lines above it
  var detail: String?
  var lines: [String]?
}

/// the designs to choose from, where they were made (Reporter)
/// the newest draft of an edition, shown where it was written
struct Draft: Decodable, Hashable {
  var n: Int
  var status: String
  var version: Int
  var path: String
  var email: String
  /// "A draft for December 25, 2026. It goes out at 7:00 AM that day, as you leave it."
  var line: String?
}

struct Design: Decodable, Identifiable, Hashable {
  var id: Int
  var name: String
  var line: String
  var chosen: Bool
  var chosenBy: String
  var path: String
  var email: String
  var choose: String
}

/// a table of proposed sources: the line above it and what "Collect N approved" sends
struct SourcesBar: Hashable { var count: String?; var ready: Int; var collect: String? }

/// one turn of a conversation, as the page shows it
enum Item: Decodable, Hashable {
  case person(id: Int, who: String, text: String)
  case answer(String)
  /// `line`: all of it in words, for the one folded line; `whole`: everything folds, links too (Reporter)
  case steps([Step], line: String, whole: Bool)
  case event(String, href: String?, linkText: String?)
  case error(String)
  case proposals([Proposal], SourcesBar)
  case made(Made)
  case designs(round: Int, [Design], open: Bool, pick: String, note: String)
  case draft(Draft)
  /// something this version of the app cannot draw: a link to it on the website stands in its place
  case unknown

  private enum K: String, CodingKey { case t, id, who, text, steps, list, href, linkText, count, ready, collect, round, open, pick, line, whole, note }
  init(from d: Decoder) throws { self = (try? Self.known(d)) ?? .unknown }
  private static func known(_ d: Decoder) throws -> Item {
    let c = try d.container(keyedBy: K.self)
    switch try c.decode(String.self, forKey: .t) {
    case "person": return .person(id: try c.decode(Int.self, forKey: .id), who: try c.decode(String.self, forKey: .who), text: try c.decode(String.self, forKey: .text))
    case "answer": return .answer(try c.decode(String.self, forKey: .text))
    case "steps": return .steps(try c.decode([Step].self, forKey: .steps), line: try c.decodeIfPresent(String.self, forKey: .line) ?? "", whole: try c.decodeIfPresent(Bool.self, forKey: .whole) ?? false)
    case "event": return .event(try c.decode(String.self, forKey: .text), href: try c.decodeIfPresent(String.self, forKey: .href), linkText: try c.decodeIfPresent(String.self, forKey: .linkText))
    case "error": return .error(try c.decode(String.self, forKey: .text))
    case "proposals": return .proposals(try c.decode([Proposal].self, forKey: .list),
      SourcesBar(count: try c.decodeIfPresent(String.self, forKey: .count), ready: try c.decodeIfPresent(Int.self, forKey: .ready) ?? 0, collect: try c.decodeIfPresent(String.self, forKey: .collect)))
    case "designs": return .designs(round: try c.decode(Int.self, forKey: .round), try c.decode([Design].self, forKey: .list),
      open: try c.decodeIfPresent(Bool.self, forKey: .open) ?? true, pick: try c.decodeIfPresent(String.self, forKey: .pick) ?? "", note: try c.decodeIfPresent(String.self, forKey: .note) ?? "")
    case "draft": return .draft(try Draft(from: d))
    case "made": return .made(try Made(from: d))
    default: return .unknown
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
  /// a spreadsheet's file
  var download: String?
  /// a comparison of a coding with codes people made: its counts, the rule, its first points
  var comparison: Comparison?
  /// a document's start in pieces, when a chart or a table is placed in it
  var parts: [Part]?

  struct Part: Decodable, Hashable { var text: String?; var made: Made? }
  struct Comparison: Decodable, Hashable {
    var line: String; var rule: String; var more: String; var points: [Point]
    /// kind: agree, differ, no_answer, no_human or to_read; word: the same in words
    struct Point: Decodable, Hashable { var doc: String; var question: String; var human: String; var machine: String; var kind: String; var word: String }
  }
}

/// a page of the site, opened in the app's web view
struct WebRef: Hashable, Identifiable {
  var path: String
  var title: String
  var id: String { path }
}
