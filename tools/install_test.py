#!/usr/bin/env python3
"""install.sh as somebody runs it, against out/release (tools/bundle.sh) behind a web server of its own, in a home of its own:
it comes, starts, comes again over itself, refuses what was changed on the way or isn't its own, and goes without what the person made."""
import functools, http.server, os, pathlib, shutil, subprocess, sys, tempfile, threading
root = pathlib.Path(__file__).resolve().parent.parent
bad = 0
def check(what, ok, more=""):
    global bad
    print(("ok   " if ok else "FAIL ") + what + ("" if ok else f"  {more}")); bad += not ok
with tempfile.TemporaryDirectory(prefix="heme-install-") as t:
    t = pathlib.Path(t); served = t / "served"; home = t / "a home"; home.mkdir(); shutil.copytree(root / "out/release", served)
    class Quiet(http.server.SimpleHTTPRequestHandler):
        def log_message(self, *a): pass
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=served)); threading.Thread(target=server.serve_forever, daemon=True).start()
    env = {"HOME": str(home), "PATH": "/usr/bin:/bin", "HEME_FROM": f"http://127.0.0.1:{server.server_port}"}
    # As it is meant to be run: read from a pipe.
    run = lambda *a: subprocess.run(["sh", "-s", "--", *a] if a else ["sh"], stdin=open(root / "install.sh"), env=env, cwd=t, capture_output=True, text=True, timeout=60)
    link, app, entry = home / ".local/bin/heme", home / ".local/share/heme-os", home / ".local/share/applications/heme.desktop"
    left = lambda: [p.name for p in (home / ".local/share").glob("heme-os.*")]

    link.parent.mkdir(parents=True); link.write_text("somebody else's")
    r = run(); check("another program called heme is left alone", r.returncode == 1 and link.read_text() == "somebody else's" and not app.exists(), r.stderr); link.unlink()
    r = run(); check("it comes with one line", r.returncode == 0 and "Heme is here." in r.stdout, r.stdout + r.stderr)
    check("and says how it is started", str(link) in r.stdout, r.stdout)
    h = subprocess.run([str(link), "--selftest"], env=env, capture_output=True, text=True, timeout=60); check("and starts through its link", h.returncode == 0, h.stdout + h.stderr)
    check("its notices came with it", all((app / f).exists() for f in ["LICENSE", "THIRD-PARTY.md", "licenses/OpenMono-OFL.txt", "licenses/Anton-OFL.txt"]))
    check("it stands among the programs", f'Exec="{app}/heme"' in entry.read_text() and (app / "icon.png").read_bytes()[:4] == b"\x89PNG")
    if shutil.which("desktop-file-validate"): d = subprocess.run(["desktop-file-validate", entry], capture_output=True, text=True); check("as the desktops want it", not d.stdout, d.stdout)
    (home / ".heme").mkdir(); (home / ".heme/mine").write_text("a list"); (app / "old").write_text("")
    r = run(); check("again, the new one stands in the place of the old", r.returncode == 0 and not (app / "old").exists() and not left(), r.stderr)
    f = served / "heme-linux-x64.tar.gz"; good = f.read_bytes(); f.write_bytes(good[:-1] + b"!")
    r = run(); check("what was changed on the way is thrown away, and the old one stays", r.returncode == 1 and "isn't what was sent" in r.stderr and (app / "heme").exists() and not left(), r.stderr)
    f.unlink(); r = run(); check("without the file it says so", r.returncode == 1 and "didn't work" in r.stderr and (app / "heme").exists() and not left(), r.stderr); f.write_bytes(good)
    r = run("--what"); check("it does nothing for a word it doesn't know", r.returncode == 1)
    r = run("--remove"); check("it goes, and what was made stays", r.returncode == 0 and not app.exists() and not link.is_symlink() and not entry.exists() and (home / ".heme/mine").exists(), r.stdout + r.stderr)
    app.mkdir(); (app / "photo").write_text("mine")
    r = run(); check("a folder of that name that isn't Heme is left alone", r.returncode == 1 and (app / "photo").exists(), r.stderr)
    r = run("--remove"); check("also when Heme is taken away", (app / "photo").exists())
sys.exit(1 if bad else 0)
