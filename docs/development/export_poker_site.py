from html.parser import HTMLParser
from pathlib import Path


class FrameSource(HTMLParser):
    def __init__(self):
        super().__init__()
        self.source = None

    def handle_starttag(self, tag, attrs):
        if tag == "iframe" and self.source is None:
            self.source = dict(attrs).get("srcdoc")


preview = Path(r"C:\Users\ricardo.tong\Documents\Codex\2026-09-09\tin\work\poker-preview.html")
destination = Path(r"C:\Users\ricardo.tong\Documents\Codex\2026-09-09\tin\outputs\poker-site\dist\index.html")
parser = FrameSource()
parser.feed(preview.read_text(encoding="utf-8"))
if not parser.source:
    raise RuntimeError("Rendered preview did not contain a srcdoc document")

document = parser.source.replace('lang="en"', 'lang="zh-CN"', 1)
start = document.find("<title>")
end = document.find("</title>", start)
if start >= 0 and end >= 0:
    document = document[:start] + "<title>GTO 四人德州扑克</title>" + document[end + 8:]

site_head = """
<meta name="description" content="四人无限注德州扑克：本地随机洗牌，与平衡型、松凶型和紧凶型三位 AI 对战。">
<meta name="theme-color" content="#10271f">
<style>
  body {
    min-height: 100vh;
    max-width: 1180px;
    margin: 0 auto !important;
    padding: clamp(1rem, 3vw, 2.5rem) !important;
    background:
      radial-gradient(circle at 50% -20%, color-mix(in srgb, var(--green) 18%, transparent), transparent 48%),
      var(--background) !important;
  }
  @media (max-width: 520px) {
    body { padding: .75rem !important; }
  }
</style>
"""
document = document.replace("</head>", site_head + "</head>", 1)
destination.parent.mkdir(parents=True, exist_ok=True)
destination.write_text(document, encoding="utf-8")
