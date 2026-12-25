#!/usr/bin/env python3
"""PROTOTYPE, throwaway. Serves the Meme Wizard redesign and replays recorded runs.

    python3 prototype/serve.py          then open http://localhost:8000/
    python3 prototype/serve.py --lan    also reachable from a phone on the same network

Mirrors app.py's three routes: /, /index.html and /process (Server-Sent Events).
Nothing here calls Gemini, Imgflip or MongoDB. The scenario and speed come from cookies
set by the yellow prototype bar.
"""
import argparse
import json
import mimetypes
import time
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlsplit

HERE = Path(__file__).resolve().parent
RUNS = {}
for path in sorted((HERE.parent / "prototype-assets/landing-examples/runs").glob("*.json")):
    run = json.loads(path.read_text())
    RUNS[run["prompt"]] = run["events"]
DEFAULT = "My code works and I don't know why."
PACE = [e["t"] for e in RUNS["The waiter said enjoy your meal. I said you too."]]

# Sizes picked to be awkward: tall screenshots, wide panels, small squares
SIZES = [(600, 600), (500, 750), (800, 450), (640, 480), (480, 640), (900, 380), (500, 500),
         (420, 900), (720, 540), (600, 400)]


def script(prompt, scenario):
    """The run as a list of (seconds, event, data). event None drops the connection."""
    events = RUNS.get(prompt) or RUNS[DEFAULT]
    slow = scenario == "slow"
    if slow:
        events = RUNS[DEFAULT]  # the recorded run with a 60 s wait and a 53 s gap
    urls = [e["data"] for e in events if e["event"] == "ai_meme"]
    times = [e["t"] for e in events] if slow else PACE
    sentiments = next(e["data"] for e in events if e["event"] == "sentiments")

    if scenario == "error-first":
        return [(times[0], "error", "429 You exceeded your current quota")]

    out = [(times[0], "sentiments", sentiments)]
    count = {"library-30": 30, "library-0": 0, "nothing": 0, "junk": 4}.get(scenario, 12)
    out += [(times[0] + 0.05, "sentiment_meme", f"/library-placeholder/{n}.svg") for n in range(1, count + 1)]
    ai = [] if scenario in ("ai-0", "nothing") else list(zip(times[1:], urls))
    if scenario == "junk":
        ai = ai[:9]
        for n, bad in ((1, "Error: No texts specified"), (3, "https://i.imgflip.com/does-not-exist.jpg"),
                       (4, "HTTP Error: 503")):
            ai[n] = (ai[n][0], bad)
        out.append((times[0] + 0.05, "sentiment_meme", "/library-placeholder/missing.png"))
    out += [(t, "ai_meme", url) for t, url in ai]

    if scenario in ("error", "drop"):
        out = out[:1 + count + 9]
        out.append((out[-1][0] + 1.5, "error" if scenario == "error" else None, "503 The model is overloaded"))
    else:
        out.append(((ai[-1][0] if ai else times[0] + 6) + 0.8, "complete", "done"))
    return out


def placeholder(n):
    w, h = SIZES[(n - 1) % len(SIZES)]
    size = round(min(w / 8.5, h / 5))
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">'
            f'<rect width="{w}" height="{h}" fill="#fff"/>'
            f'<path d="M0 0L{w} {h}M{w} 0L0 {h}" stroke="#D5DBDD" stroke-width="4"/>'
            f'<text x="50%" y="50%" text-anchor="middle" font-family="sans-serif" font-size="{size}" fill="#545B5E">'
            f'<tspan x="50%" dy="-.2em">Placeholder</tspan><tspan x="50%" dy="1.2em">library {n}</tspan></text></svg>')


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        url = urlsplit(self.path)
        path = unquote(url.path)
        if path == "/process":
            return self.stream(parse_qs(url.query).get("prompt", [""])[0])
        if path.startswith("/library-placeholder/"):
            stem = path.rsplit("/", 1)[1].removesuffix(".svg")
            if not stem.isdigit() or not 1 <= int(stem) <= 99:
                return self.send_error(404)
            return self.reply(placeholder(int(stem)).encode(), "image/svg+xml")
        pages = {"/": "templates/landing.html", "/index.html": "templates/index.html"}
        file = (HERE / pages.get(path, path.lstrip("/"))).resolve()
        allowed = path in pages or file.is_relative_to(HERE / "static")
        if not allowed or not file.is_file():
            return self.send_error(404)
        self.reply(file.read_bytes(), mimetypes.guess_type(file.name)[0] or "application/octet-stream")

    def reply(self, body, kind):
        self.send_response(200)
        self.send_header("Content-Type", kind + ("; charset=utf-8" if kind.startswith("text/") else ""))
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache")
        self.end_headers()
        self.wfile.write(body)

    def stream(self, prompt):
        cookie = SimpleCookie(self.headers.get("Cookie", ""))
        scenario = cookie["scenario"].value if "scenario" in cookie else "normal"
        try:
            speed = max(0.5, min(50, float(cookie["speed"].value)))
        except (KeyError, ValueError):
            speed = 1
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.close_connection = True
        start = time.monotonic()
        try:
            self.wfile.flush()
            for at, event, data in script(prompt, scenario):
                time.sleep(max(0, at / speed - (time.monotonic() - start)))
                if event is None:
                    return
                self.wfile.write(f"event: {event}\ndata: {data}\n\n".encode())
                self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError):
            pass

    def log_message(self, *args):
        pass


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--lan", action="store_true", help="listen on every network interface")
    args = parser.parse_args()
    server = ThreadingHTTPServer(("0.0.0.0" if args.lan else "127.0.0.1", args.port), Handler)
    server.daemon_threads = True
    print(f"Prototype on http://localhost:{args.port}/", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
