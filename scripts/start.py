#!/usr/bin/env python3
"""Serve the unpacked SBX Web application locally, without third-party modules."""

import argparse
import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from shutil import which
from urllib.parse import unquote
import webbrowser


HOST = "127.0.0.1"
PORT = 5186
URL = f"http://{HOST}:{PORT}/"
WEB = Path(__file__).resolve().parent / "web"
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".svg": "image/svg+xml",
    ".wasm": "application/wasm",
    ".woff2": "font/woff2",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/plain; charset=utf-8",
}


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        self.respond(True)

    def do_HEAD(self):
        self.respond(False)

    def respond(self, send_body):
        if self.headers.get("Host") != f"{HOST}:{PORT}":
            self.send_error(400)
            return

        name = unquote(self.path.partition("?")[0])
        if name == "/":
            name = "/index.html"
        # Use a fixed list of files. No directory listings, redirects or path joins from requests.
        resource = self.server.resources.get(name)
        if resource is None:
            self.send_error(404)
            return
        content_type, body = resource
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Security-Policy", self.server.csp)
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.end_headers()
        if send_body:
            self.wfile.write(body)

    def log_message(self, format, *args):
        pass


def resources():
    if not WEB.is_dir() or WEB.resolve() != WEB:
        raise SystemExit("Распакуйте архив полностью. Рядом со start.py нужна папка web.")
    files = {}
    for path in WEB.rglob("*"):
        if not path.is_file() or path.resolve() != path or path.suffix.lower() not in TYPES:
            continue
        name = "/" + path.relative_to(WEB).as_posix()
        files[name] = (TYPES[path.suffix.lower()], path.read_bytes())
    if not {"/index.html", "/g6.wasm"} <= files.keys():
        raise SystemExit("В web отсутствует index.html или g6.wasm. Распакуйте архив заново.")
    return files


def open_chrome():
    candidates = [which(n) for n in ("google-chrome-stable", "google-chrome", "chromium", "chromium-browser")]
    if os.name == "nt":
        for key in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
            if key in os.environ:
                candidates.append(Path(os.environ[key]) / "Google/Chrome/Application/chrome.exe")
    for path in candidates:
        if path and Path(path).is_file():
            try:
                if webbrowser.BackgroundBrowser(str(path)).open(URL):
                    return
            except (OSError, webbrowser.Error):
                continue
    print("Откройте адрес выше в Chrome.", flush=True)


def main():
    parser = argparse.ArgumentParser(description="Запустить локальную панель SBX Web")
    parser.add_argument("--no-browser", action="store_true", help="Не открывать окно Chrome")
    args = parser.parse_args()
    files = resources()
    # Serve the same policy as Pages. The configuration file is not a web resource.
    csp = next((line.split(":", 1)[1].strip() for line in (WEB / "_headers").read_text("utf-8").splitlines()
                if line.strip().startswith("Content-Security-Policy:")), None)
    if not csp:
        raise SystemExit("Missing Content-Security-Policy in web/_headers")
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError as error:
        raise SystemExit(f"Не удалось открыть {URL} Проверьте, свободен ли порт {PORT}. {error}") from None
    with server:
        server.resources = files
        server.csp = csp
        print(f"SBX Web   {URL}   Остановка — Ctrl+C", flush=True)
        try:
            if not args.no_browser:
                open_chrome()
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
