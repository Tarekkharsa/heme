#!/usr/bin/env python3
"""Makes the website: build-site.py OUT. Needs out/heme.html (build-web.py) and the pictures that
`node tools/site_shots.mjs OUT/img` made. The page is site/page.html in five languages, and OUT/try/ is Heme itself.
HEME_RELEASE names the release whose files the page offers, such as v0.1.0; without it the page says there are none yet."""
import base64, html, json, os, re, shutil, struct, sys
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, f"{root}/site")
from words import LANGS, W
from gallery import G, GROUPS
out = sys.argv[1]
site, repo, release = "https://tarekkharsa.github.io/heme/", "https://github.com/Tarekkharsa/heme", os.environ.get("HEME_RELEASE", "")
scenes = json.load(open(f"{root}/site/scenes.json"))["scenes"]
files = f"{repo}/releases/download/{release}/"
doc = lambda name: f"{repo}/blob/main/docs/{name}"

def size(path):
    b = open(path, "rb").read(24)
    return struct.unpack(">II", b[16:24])

def page(k, lang):
    say = {name: texts[k] for name, texts in W.items()}
    own, up = ("", "") if lang == "en" else (f"{lang}/", "../")
    links = {"try": f"{up}try/", "guide": f"{repo}#run-it", "apple": doc("APPLE.md"), "pc": doc("INSTALL-PC.md"), "issues": f"{repo}/issues",
             "win": files + "heme-windows-x64.exe", "winarm": files + "heme-windows-arm64.exe", "apk": files + "heme.apk"}
    # A text's own {name} becomes an address; a name that isn't one stops the build.
    say = {name: re.sub(r"\{(\w+)\}", lambda m: links[m[1]], text) for name, text in say.items()}
    pictures = f"{out}/img/{lang}"
    def picture(name, text, lazy=True):
        w, h = size(f"{pictures}/{name}.png")
        return f'<img src="{up}img/{lang}/{name}.png" width="{w}" height="{h}" alt="{html.escape(text)}"{" loading=lazy" if lazy else ""}>'
    count = len(json.load(open(f"{pictures}/form.json")))
    frames = "".join(picture(f"form-{n}", "", False).replace("<img ", '<img class="on" ' if n == count else "<img ") for n in range(count + 1))
    def shot(name, kind, device):
        s = scenes[name]
        said = [*s.get("more", {}).get(lang, []), s["say"][lang]] if name == "desk" else [s["say"][lang]]
        lines = "".join(f"<span>{html.escape(x)}</span>" for x in said)
        return f'<figure class="{kind}"><figcaption><p class="said">{lines}</p><p class="note">{say[name]}</p></figcaption><div class="device {device}">{picture(name, say[name])}</div></figure>'
    shots = "".join([shot("dentist", "", "phone"), shot("pills", "", "phone"), shot("memory", "", "phone"), shot("desk", "wide", ""), shot("child", "big", ""), shot("timer", "", "watch")])
    way = lambda head, *body: f'<div class="way"><h3>{say[head]}</h3><div>{"".join(body)}</div></div>'
    p = lambda name, kind="": f'<p{kind}>{say[name]}</p>'
    ways = [way("s1", f'<ol><li>{say["s1a"]}</li><li>{say["s1b"]}</li><li>{say["s1c"]}</li></ol>', p("s1d", ' class="dim"'))]
    if release: ways += [way("s2", p("s2a"), f"<pre><code>curl -fsSL {site}install.sh | sh</code></pre>", p("s2b")), way("s3", p("s3a")), way("s4", p("s4a"))]
    else: ways += [f'<div class="way"><h3>{say["s2"]}<br>{say["s3"]}<br>{say["s4"]}</h3><div>{p("pending")}</div></div>']
    ways += [way("s5", p("s5a")), way("s6", p("s6a"))]
    # Somebody whose browser speaks one of the others is met in it, once, and only at the front door.
    first = "" if lang != "en" else """<script>
try { const l = (navigator.languages || []).map(x => x.slice(0, 2)).find(x => %s.includes(x)); if (l && l !== 'en' && !localStorage.getItem('heme-site')) { localStorage.setItem('heme-site', l); location.replace(l + '/'); } } catch {}
</script>""" % json.dumps([l for l, _ in LANGS])
    fill = {**say, "lang": lang, "dir": "rtl" if lang == "ar" else "ltr", "site": site, "own": own, "up": up, "try": links["try"], "try_word": say["try"],
            "alternates": "\n".join(f'<link rel="alternate" hreflang="{l}" href="{site}{"" if l == "en" else l + "/"}">' for l, _ in LANGS),
            "first": first, "own_up": "", "all": G["all"][k], "frames": frames, "shots": shots, "ways": "".join(ways), "full": json.dumps(say["fullscreen"], ensure_ascii=False),
            "langs": "".join(f'<a href="{up}{"" if l == "en" else l + "/"}" lang="{l}" hreflang="{l}"{" aria-current=page" if l == lang else ""} onclick="try{{localStorage.setItem(\'heme-site\',\'{l}\')}}catch{{}}">{name}</a>' for l, name in LANGS),
            "differences": "".join(f'<div><dt>{say[f"d{n}"]}</dt><dd>{say[f"d{n}t"]}</dd></div>' for n in range(1, 7)),
            "source_at": repo, "why_at": doc("WHY.md")}
    text = open(f"{root}/site/page.html").read()
    text = re.sub(r"\{(\w+)\}", lambda m: fill[m[1]], text)
    os.makedirs(f"{out}/{own}", exist_ok=True)
    open(f"{out}/{own}index.html", "w").write(text)

def gallery(k, lang):
    """The widgets to take. Each button is a link that Heme itself reads (core/gift.blood), so it works without this page's script."""
    say = {**{n: t[k] for n, t in W.items()}, **{n: t[k] for n, t in G.items()}}
    own, up = ("", "../") if lang == "en" else (f"{lang}/", "../../")
    pictures = f"{out}/img/{lang}"
    names = json.load(open(f"{pictures}/names.json"))
    def card(n, about):
        src = open(f"{root}/catalogue/{n}.cell", encoding="utf-8").read()
        name = html.escape(names[n][:1].upper() + names[n][1:])
        hosts = re.findall(r"^needs net (\S+)", src, re.M)
        reach = f'{say["asks"]} <bdi>{", ".join(hosts)}</bdi>' if hosts else say["alone"]
        w, h = size(f"{pictures}/w/{n}.png")
        return (f'<article id="{n}"><a class="see" href="{up}try/#add-{n}" tabindex="-1" aria-hidden="true"><img src="{up}img/{lang}/w/{n}.png" width="{w}" height="{h}" alt="" loading="lazy"></a>'
                f'<h3>{name}</h3><p>{html.escape(about)}</p><p class="reach">{reach}</p>'
                f'<div class="keys"><a class="key loud" href="{up}try/#add-{n}" aria-label="{say["add"]}: {name}">{say["add"]}</a><button class="key copy" type="button" hidden>{say["copylink"]}</button></div>'
                f'<details><summary>{say["made_how"]}</summary><pre lang="en" tabindex="0"><code>{html.escape(src.strip())}</code></pre></details></article>')
    groups = "".join(f'<section class="shelf"><h2>{html.escape(head[k])}</h2><div class="cards">{"".join(card(n, t[k]) for n, t in all.items())}</div></section>' for head, all in GROUPS)
    fill = {**say, "lang": lang, "dir": "rtl" if lang == "ar" else "ltr", "site": site, "own": own, "up": up, "groups": groups,
            "alternates": "\n".join(f'<link rel="alternate" hreflang="{l}" href="{site}{"" if l == "en" else l + "/"}gallery/">' for l, _ in LANGS),
            "langs": "".join(f'<a href="{up}{"" if l == "en" else l + "/"}gallery/" lang="{l}" hreflang="{l}"{" aria-current=page" if l == lang else ""} onclick="try{{localStorage.setItem(\'heme-site\',\'{l}\')}}catch{{}}">{name}</a>' for l, name in LANGS),
            "says": json.dumps({n: say[n] for n in ["copied", "copylink", "close", "fullscreen"]}, ensure_ascii=False), "source_at": repo, "why_at": doc("WHY.md")}
    text = re.sub(r"\{(\w+)\}", lambda m: fill[m[1]], open(f"{root}/site/gallery.html").read())
    os.makedirs(f"{out}/{own}gallery", exist_ok=True)
    open(f"{out}/{own}gallery/index.html", "w").write(text)

for k, (lang, _) in enumerate(LANGS):
    page(k, lang)
    gallery(k, lang)

# Heme itself. This server passes nothing between devices, which the page has to know; and it is large, so it says it is coming.
heme = open(f"{root}/out/heme.html").read()
coming = json.dumps({l: W["loading"][k] for k, (l, _) in enumerate(LANGS)}, ensure_ascii=False)
def put(text, before, new):
    assert text.count(before) == 1, before
    return text.replace(before, new + before)
heme = put(heme, '<meta name="theme-color"', f'<meta name="heme-alone" content="1">\n<meta name="description" content="{html.escape(W["lead"][0])}">\n<link rel="canonical" href="{site}try/">\n<link rel="manifest" href="app.webmanifest">\n<link rel="apple-touch-icon" href="../icon.png">\n')
heme = put(heme, '<div id="keys" role="toolbar">', f"""<p id="coming" role="status" style="position:fixed;inset:auto 24px 45%;margin:0;text-align:center;color:#edece7;font:16px/1.5 ui-monospace,monospace;pointer-events:none"></p>
<script>document.getElementById('coming').textContent = (t => t[(navigator.language || '').slice(0, 2)] || t.en)({coming});</script>
""")
end = heme.rindex("</script>")
heme = heme[:end] + "if (window.isSecureContext) navigator.serviceWorker?.register('sw.js').catch(() => {});\n{ const t = setInterval(() => { if (running || !$('notice').hidden) { clearInterval(t); $('coming').remove(); } }, 50); }\n" + heme[end:]
os.makedirs(f"{out}/try", exist_ok=True); open(f"{out}/try/index.html", "w").write(heme)
# It opens without a network, and can be put beside the other programs of a phone or a computer, from the browser alone.
shutil.copy(f"{root}/site/sw.js", f"{out}/try/sw.js")
json.dump({"name": "Heme", "short_name": "Heme", "id": "./", "start_url": "./", "scope": "./", "display": "standalone", "background_color": "#0a0a0a", "theme_color": "#0a0a0a",
           "icons": [{"src": "../icon.png", "sizes": "512x512", "type": "image/png"}]}, open(f"{out}/try/app.webmanifest", "w"))
open(f"{out}/icon.png", "wb").write(base64.b64decode(re.search(r'id="icon"[^>]*base64,([^"]+)', heme)[1]))

# Whoever hands out a copy hands these out with it (THIRD-PARTY.md).
shutil.copy(f"{root}/site/style.css", out)
for d in ["fonts", "licenses"]: shutil.copytree(f"{root}/{'site/' if d == 'fonts' else ''}{d}", f"{out}/{d}", dirs_exist_ok=True)
shutil.copy(f"{root}/LICENSE", f"{out}/licenses/Heme-MIT.txt"); shutil.copy(f"{root}/THIRD-PARTY.md", f"{out}/THIRD-PARTY.txt")
names = sorted(n for n in os.listdir(f"{out}/licenses") if n.endswith(".txt"))
open(f"{out}/licenses/index.html", "w").write('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Licences</title><link rel="stylesheet" href="../style.css"><section class="state" style="padding:40px"><h2>Licences</h2>' + "".join(f'<p><a href="{n}">{n}</a></p>' for n in names) + '<p><a href="../THIRD-PARTY.txt">THIRD-PARTY.txt</a></p></section></html>')
if release: open(f"{out}/install.sh", "w").write(open(f"{root}/install.sh").read().replace("@RELEASE@", release))
open(f"{out}/.nojekyll", "w").close()
print(out, sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs) >> 20, "MB")
