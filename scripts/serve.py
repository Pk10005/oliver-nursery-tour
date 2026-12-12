#!/usr/bin/env python3
"""
Local server for Oliver's Nursery + Living Room Design Studio.
Serves static studio files and provides GET/POST /api/state persistence
backed by data/nursery_state.json.
"""
import argparse
import http.server
import json
import os
import socketserver
import webbrowser
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
STATE_FILE = ROOT_DIR / "data" / "nursery_state.json"


class NurseryStudioHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT_DIR), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        super().end_headers()

    def do_GET(self):
        if self.path == "/" or self.path == "":
            self.send_response(302)
            self.send_header("Location", "/studio/")
            self.end_headers()
            return
        if self.path == "/api/state":
            try:
                data = STATE_FILE.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
            except Exception as exc:
                self._send_json(500, {"error": str(exc)})
            return
        if self.path == "/api/renders":
            renders_dir = ROOT_DIR / "renders"
            files = []
            if renders_dir.exists():
                for p in sorted(renders_dir.iterdir()):
                    if p.suffix.lower() in {".png", ".jpg", ".jpeg", ".webp"}:
                        files.append({"name": p.name, "url": f"/renders/{p.name}"})
            self._send_json(200, {"renders": files})
            return
        super().do_GET()

    def do_POST(self):
        if self.path == "/api/state":
            try:
                length = int(self.headers.get("Content-Length", "0"))
                raw = self.rfile.read(length)
                parsed = json.loads(raw.decode("utf-8"))
                tmp = STATE_FILE.with_suffix(".json.tmp")
                tmp.write_text(json.dumps(parsed, indent=2) + "\n", encoding="utf-8")
                os.replace(tmp, STATE_FILE)
                self._send_json(200, {"ok": True, "saved_to": str(STATE_FILE)})
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            return
        self._send_json(404, {"error": "Not found"})

    def _send_json(self, code, payload):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, format, *args):
        pass


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def main():
    parser = argparse.ArgumentParser(description="Run Oliver's Nursery Design Studio")
    parser.add_argument("--port", type=int, default=8787, help="Port to listen on (default: 8787)")
    parser.add_argument("--open", action="store_true", help="Open browser automatically")
    args = parser.parse_args()

    httpd = None
    bound_port = args.port
    for candidate in range(args.port, args.port + 15):
        try:
            httpd = ReusableTCPServer(("127.0.0.1", candidate), NurseryStudioHandler)
            bound_port = candidate
            break
        except OSError:
            continue
    if httpd is None:
        raise RuntimeError(f"Could not bind any port starting at {args.port}")

    url = f"http://127.0.0.1:{bound_port}/studio/"
    with httpd:
        print(f"Oliver's Nursery Design Studio running at {url}", flush=True)
        print(f"Workspace root: {ROOT_DIR}", flush=True)
        print("Press Ctrl+C to stop.", flush=True)
        if args.open:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nShutting down studio server.")


if __name__ == "__main__":
    main()
