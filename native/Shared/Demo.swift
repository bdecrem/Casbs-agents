import Foundation

/// Made-up data for pictures of the app without any server: launched with `-WorkshopDemo 1 -WorkshopBase
/// http://localhost:1` (only with a local address), the app answers /api/* from here, sends nothing, and draws Reporter's
/// designs from a made-up email. The people, projects and studies are invented.
enum Demo {
  static let on: Bool = {
    let d = UserDefaults.standard
    let base = URL(string: d.string(forKey: "WorkshopBase") ?? "")?.host ?? ""
    return d.bool(forKey: "WorkshopDemo") && ["localhost", "127.0.0.1"].contains(base)
  }()

  static var me: Me { try! JSONDecoder().decode(Me.self, from: answer("/api/me")!) }

  static func answer(_ path: String) -> Data? {
    let p = path.components(separatedBy: "?")[0]
    let s: String?
    switch p {
    case "/api/me": s = meJSON
    case "/api/p/bea/sleep": s = project("sleep", "Sleep and screens", "reporter", conversations: #"[{"id":1,"title":"Designs","said":3,"lastAt":"2026-12-17T10:00:00.000Z","answering":false}]"#)
    case "/api/p/bea/tides": s = project("tides", "Tide pools", "researcher", conversations: #"[{"id":1,"title":"The question","said":2,"lastAt":"2026-12-16T10:00:00.000Z","answering":false}]"#)
    case "/api/p/bea/markets": s = project("markets", "Night markets", "reporter", conversations: "[]")
    case "/api/p/bea/birds": s = project("birds", "Bird songs", "researcher", conversations: "[]")
    case "/api/p/bea/sleep/chat/1": s = designsThread
    case "/api/p/bea/tides/chat/1": s = tidesThread
    default: s = nil
    }
    return s?.data(using: .utf8)
  }

  static let meJSON = #"""
  {"signedIn":true,"csrf":"demo","connected":true,
   "user":{"name":"Bea Dale","handle":"bea","email":"bea@example.com","look":"night","owner":false},
   "types":[{"key":"researcher","label":"Researcher","what":"Finds and reads sources for a question.","ready":true,"conversation":true},
            {"key":"reporter","label":"Reporter","what":"Writes a newsletter from new studies.","ready":true,"conversation":true}],
   "projects":[
    {"id":"1","name":"Sleep and screens","type":"reporter","path":"/bea/sleep","owner":"Bea Dale","mine":true,"members":1,"createdAt":"2026-12-10T10:00:00.000Z"},
    {"id":"2","name":"Tide pools","type":"researcher","path":"/bea/tides","owner":"Bea Dale","mine":true,"members":1,"createdAt":"2026-12-09T10:00:00.000Z"},
    {"id":"3","name":"Night markets","type":"reporter","path":"/bea/markets","owner":"Bea Dale","mine":true,"members":1,"createdAt":"2026-12-08T10:00:00.000Z"},
    {"id":"4","name":"Bird songs","type":"researcher","path":"/bea/birds","owner":"Bea Dale","mine":true,"members":1,"createdAt":"2026-12-07T10:00:00.000Z"}]}
  """#

  static func project(_ slug: String, _ name: String, _ type: String, conversations: String) -> String {
    let label = type == "reporter" ? "Reporter" : "Researcher"
    return #"""
    {"project":{"id":"\#(slug)","name":"\#(name)","type":"\#(type)","typeLabel":"\#(label)","path":"/bea/\#(slug)","ready":true,"conversation":true,"mine":true},
     "pages":[],"conversations":\#(conversations),"jobs":[],"question":"","plan":"","planStatus":"","overview":\#(type == "researcher"),
     "help":"conversation","greeting":"What is the newsletter about, and who will read it?"}
    """#
  }

  static let designsThread = #"""
  {"id":1,"title":"Designs","path":"/bea/sleep/chat/1","connected":true,"items":[
   {"t":"person","id":1,"who":"Bea Dale","text":"Show me a few ways the newsletter could look."},
   {"t":"designs","round":1,"list":[
    {"id":1,"name":"Index","line":"A dark masthead, the lead story large, then the rest as an index with the source beside each.","chosen":false,"chosenBy":"","path":"/bea/sleep/designs/1","email":"demo:index","choose":"/bea/sleep/designs/1/choose"},
    {"id":2,"name":"Front page","line":"Three stories across the top, the rest below.","chosen":false,"chosenBy":"","path":"/bea/sleep/designs/2","email":"demo:front","choose":"/bea/sleep/designs/2/choose"},
    {"id":3,"name":"Margins","line":"One column, notes in the margin.","chosen":false,"chosenBy":"","path":"/bea/sleep/designs/3","email":"demo:margins","choose":"/bea/sleep/designs/3/choose"},
    {"id":4,"name":"Tiles","line":"Every story a tile of the same size.","chosen":false,"chosenBy":"","path":"/bea/sleep/designs/4","email":"demo:tiles","choose":"/bea/sleep/designs/4/choose"}]},
   {"t":"answer","text":"The four designs are in the conversation now, side by side, each drawn on the test edition under the name Late Lamp: Index, Front page, Margins and Tiles. Which one do you want to start from?"}]}
  """#

  static let tidesThread = #"""
  {"id":1,"title":"The question","path":"/bea/tides/chat/1","connected":true,"items":[
   {"t":"person","id":1,"who":"Bea Dale","text":"Which animals in a tide pool live longest, and how do we know?"},
   {"t":"answer","text":"Good question to start from. Do you want to stay with the Pacific coast, or look at tide pools anywhere?"}]}
  """#

  /// the made-up email a design shows (Index): the paper, the section word, a serif headline, its authors
  static func email(_ path: String) -> String {
    #"""
    <!doctype html><html><head><meta name="viewport" content="width=device-width"><style>
    @font-face{font-family:PS;src:url(data:font/ttf;base64,\#(font("PublicSans-Regular")))}
    @font-face{font-family:PS;font-weight:600;src:url(data:font/ttf;base64,\#(font("PublicSans-SemiBold")))}
    @font-face{font-family:SS;font-weight:600;src:url(data:font/ttf;base64,\#(font("SourceSerif4-SemiBold")))}
    html,body{margin:0;background:#f5f2ec;color:#1d1b18}
    body{padding:30px 32px;font:24px/1.45 PS,sans-serif}
    p{margin:0}.k{color:#9a4a17;font-weight:600;margin:32px 0 19px}
    h4{font:600 35px/1.22 SS,Georgia,serif;margin:0 0 16px;letter-spacing:-.005em}.by{color:#7a7268;margin-bottom:10px}
    </style></head><body>
    <p style="font:600 30px/1.2 SS,serif;margin-bottom:18px">Late Lamp</p>
    <p>A weekly letter on sleep and the screens we keep beside the bed. This week: what a phone on the pillow does to the hours after midnight, and what happens to the part of you that used to wind down on its own? One study instead of two; the reason is at the bottom.</p>
    <p class="k">New studies</p>
    <h4>Night owls who read on a phone sleep forty minutes less. Which came first is anyone's guess.</h4>
    <p class="by">R. Okafor, L. Brandt and others</p>
    <p>Researchers read screen time straight off the phones of four hundred students rather than asking them, then compared it with a week of sleep measured at the wrist.</p>
    </body></html>
    """#
  }

  static func font(_ name: String) -> String {
    guard let url = Bundle.main.url(forResource: name, withExtension: "ttf"), let d = try? Data(contentsOf: url) else { return "" }
    return d.base64EncodedString()
  }
}
