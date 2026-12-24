#!/usr/bin/env python3
"""Serves the score player and turns PDFs or pictures of sheet music into MusicXML with Audiveris.

    POST   /api/jobs              the file as the request body (application/octet-stream) -> {"id"}
    GET    /api/jobs/<id>         {"state", "page", "pages", "progress", "ahead", "movements", "error"}
    GET    /api/jobs/<id>/<n>     movement n, as .mxl
    DELETE /api/jobs/<id>         stop the job and delete its files
    GET    /api/health            {"pdf": true} if Audiveris was found

Only Python's standard library is needed. Settings are environment variables; see the README.
"""
import io, json, os, re, secrets, shutil, signal, subprocess, sys, tempfile, threading, time
from collections import OrderedDict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = {"index.html", "style.css", "js", "lib", "sounds", "omr"}
env = os.environ.get
HOST, PORT = env("HOST", "127.0.0.1"), int(env("PORT", "8000"))
MAX_BYTES = int(env("MAX_MB", "40")) * 1024 * 1024
MAX_PAGES, MAX_QUEUE = int(env("MAX_PAGES", "40")), int(env("MAX_QUEUE", "10"))
WORKERS, KEEP = int(env("WORKERS", "1")), int(env("KEEP_MINUTES", "30")) * 60
ORIGIN = env("ALLOW_ORIGIN", "")
STEPS = ["LOAD", "BINARY", "SCALE", "GRID", "HEADERS", "STEM_SEEDS", "BEAMS", "LEDGERS", "HEADS", "STEMS", "REDUCTION",
         "CUE_BEAMS", "TEXTS", "MEASURES", "CHORDS", "CURVES", "SYMBOLS", "LINKS", "RHYTHMS", "PAGE"]
KINDS = [(b"%PDF", ".pdf"), (b"\x89PNG", ".png"), (b"\xff\xd8\xff", ".jpg"), (b"II*\0", ".tif"), (b"MM\0*", ".tif")]


def find_audiveris():
    for p in [env("AUDIVERIS"), shutil.which("Audiveris"), shutil.which("audiveris"), "/opt/audiveris/bin/Audiveris",
              "/Applications/Audiveris.app/Contents/MacOS/Audiveris", r"C:\Program Files\Audiveris\Audiveris.exe"]:
        if p and Path(p).is_file():
            return str(p)


AUDIVERIS = find_audiveris()
jobs, lock, ready = OrderedDict(), threading.Lock(), threading.Condition()


class Job:
    def __init__(self, data, ext):
        self.id, self.state, self.error = secrets.token_urlsafe(18), "waiting", ""
        self.dir = Path(tempfile.mkdtemp(prefix="score-"))
        self.file = self.dir / ("score" + ext)
        self.file.write_bytes(data)
        self.page = self.pages = 0
        self.step, self.files, self.proc, self.touched = 0, [], None, time.time()

    def info(self):
        self.touched = time.time()
        done = (max(self.page - 1, 0) + self.step / len(STEPS)) / self.pages if self.pages else 0
        waiting = [j for j in list(jobs.values()) if j.state in ("waiting", "working")]
        return {"state": self.state, "page": self.page, "pages": self.pages, "progress": round(min(done, 1), 3),
                "ahead": waiting.index(self) if self in waiting else 0, "movements": len(self.files), "error": self.error}

    def fail(self, text):
        if self.state != "stopped":
            self.state, self.error = "failed", text

    def kill(self):
        if self.proc and self.proc.poll() is None:
            try:
                os.killpg(self.proc.pid, signal.SIGKILL) if os.name == "posix" else self.proc.kill()
            except ProcessLookupError:
                pass

    def stop(self):
        self.state = "stopped"
        self.kill()
        if not self.proc:
            shutil.rmtree(self.dir, ignore_errors=True)

    def run(self):
        out = self.dir / "out"
        self.state = "working"
        self.proc = subprocess.Popen([AUDIVERIS, "-batch", "-export", "-output", str(out), "--", str(self.file)],
                                     stdout=subprocess.PIPE, stderr=subprocess.STDOUT, stdin=subprocess.DEVNULL, text=True,
                                     errors="replace", cwd=self.dir, start_new_session=os.name == "posix")
        if self.state == "stopped":
            self.kill()
        timed_out = threading.Event()
        timer = threading.Timer(300, lambda: (timed_out.set(), self.kill()))
        timer.start()
        log = []
        for line in self.proc.stdout:
            log = log[:20] + log[20:][-40:] + [line]
            if m := re.search(r"\| (\d+) sheets? in ", line):
                self.pages = int(m[1])
                if self.pages > MAX_PAGES:
                    self.fail(f"This file has {self.pages} pages, and the limit is {MAX_PAGES}.")
                    self.kill()
                timer.cancel()
                timer = threading.Timer(180 + 120 * self.pages, lambda: (timed_out.set(), self.kill()))
                timer.start()
            elif m := re.search(r"\[score(?:#(\d+))?\]\s+StepMonitoring .*\| (\w+)\s*$", line):
                self.pages, self.page = self.pages or 1, int(m[1] or 1)
                self.step = STEPS.index(m[2]) if m[2] in STEPS else self.step
        self.proc.wait()
        timer.cancel()
        self.files = sorted(out.rglob("*.mxl"), key=lambda p: [int(x) if x.isdigit() else x for x in re.split(r"(\d+)", p.name)])
        if self.state != "working":
            return
        if timed_out.is_set():
            self.fail("Reading this score took too long, so it was stopped.")
        elif self.files:
            self.state = "done"
        else:
            sys.stderr.write("Audiveris made no score:\n" + "".join(log))
            broken = any('Exception in thread "main"' in x for x in log)
            self.fail("The converter is not installed correctly. Its log says what is missing." if broken else "No music could be read from this file. It works best with printed notation, sharp and straight, at 300 dpi or more.")


def worker():
    while True:
        with ready:
            while not (job := next((j for j in list(jobs.values()) if j.state == "waiting"), None)):
                ready.wait()
            job.state = "working"
        try:
            job.run()
        except Exception as e:  # keep the worker alive whatever one file does
            sys.stderr.write(f"Conversion failed: {e!r}\n")
            job.fail("The converter could not process this file.")
        if job.state != "done":
            shutil.rmtree(job.dir, ignore_errors=True)


def sweep():
    while True:
        time.sleep(60)
        for j in list(jobs.values()):
            # A job nobody has asked about for a while belongs to a closed page.
            if time.time() - j.touched > (KEEP if j.state == "done" else 300):
                remove(j)


def remove(job):
    with lock:
        jobs.pop(job.id, None)
    job.stop()
    if job.files:
        shutil.rmtree(job.dir, ignore_errors=True)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)

    def end_headers(self):
        if ORIGIN and self.path.startswith("/api/"):
            self.send_header("Access-Control-Allow-Origin", ORIGIN)
            self.send_header("Access-Control-Allow-Methods", "GET, POST, DELETE")
            self.send_header("Access-Control-Allow-Headers", "Content-Type")
        if self.path.startswith("/omr/"):
            self.send_header("Accept-Ranges", "bytes")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def reply(self, code, data, kind="application/json"):
        body = data if isinstance(data, bytes) else json.dumps(data).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def job(self):
        m = re.fullmatch(r"/api/jobs/([\w-]+)(?:/(\d+))?", self.path)
        return (jobs.get(m[1]), m[2]) if m else (None, None)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/health":
            return self.reply(200, {"pdf": bool(AUDIVERIS), "maxBytes": MAX_BYTES})
        if self.path.startswith("/api/"):
            job, n = self.job()
            if not job:
                return self.reply(404, {"error": "That conversion is no longer here. Open the file again."})
            if n is None:
                return self.reply(200, job.info())
            job.touched = time.time()
            if job.state != "done" or int(n) >= len(job.files):
                return self.reply(404, {"error": "There is no such movement."})
            return self.reply(200, job.files[int(n)].read_bytes(), "application/vnd.recordare.musicxml")
        super().do_GET()

    def send_head(self):
        path = Path(self.translate_path(self.path))
        if path == ROOT:
            path = ROOT / "index.html"
        try:
            top = path.resolve().relative_to(ROOT).parts[0]
        except (ValueError, IndexError):
            top = ""
        if top not in PUBLIC or path.is_dir():
            self.send_error(404)
            return None
        # Reading PDFs in the browser needs parts of files, which the standard library does not send.
        m = re.fullmatch(r"bytes=(\d+)-(\d*)", self.headers.get("Range", ""))
        if not m or not path.is_file():
            return super().send_head()
        size = path.stat().st_size
        first, last = int(m[1]), min(int(m[2] or size - 1), size - 1)
        if first > last:
            self.send_response(416)
            self.send_header("Content-Range", f"bytes */{size}")
            self.send_header("Content-Length", "0")
            self.end_headers()
            return None
        with path.open("rb") as f:
            f.seek(first)
            data = f.read(last - first + 1)
        self.send_response(206)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Range", f"bytes {first}-{last}/{size}")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        return io.BytesIO(data)

    def do_POST(self):
        self.close_connection = True  # an unread body must not be taken for the next request
        if self.path != "/api/jobs":
            return self.reply(404, {"error": "Not found."})
        if not AUDIVERIS:
            return self.reply(503, {"error": "Audiveris is not installed on this server, so it cannot read PDFs."})
        if self.headers.get("Content-Type") != "application/octet-stream":
            return self.reply(415, {"error": "Send the file as application/octet-stream."})
        size = int(self.headers.get("Content-Length") or 0)
        if not 0 < size <= MAX_BYTES:
            return self.reply(413, {"error": f"This file is too large. The limit is {MAX_BYTES >> 20} MB."})
        data = self.rfile.read(size)
        ext = next((e for sig, e in KINDS if data.startswith(sig)), None)
        if len(data) != size or not ext:
            return self.reply(415, {"error": "Only PDF, PNG, JPEG and TIFF files can be converted."})
        with ready:
            if sum(j.state in ("waiting", "working") for j in jobs.values()) >= MAX_QUEUE:
                return self.reply(503, {"error": "The converter is busy. Try again in a few minutes."})
            job = Job(data, ext)
            with lock:
                jobs[job.id] = job
            ready.notify()
        self.reply(202, {"id": job.id})

    def do_DELETE(self):
        job, n = self.job()
        if job and n is None:
            remove(job)
        self.reply(200, {})

    def log_message(self, fmt, *args):
        if "/api/jobs/" not in self.path:
            super().log_message(fmt, *args)


if __name__ == "__main__":
    for _ in range(WORKERS):
        threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=sweep, daemon=True).start()
    print(f"Score player: http://{'localhost' if HOST in ('127.0.0.1', '0.0.0.0') else HOST}:{PORT}")
    print(f"Reading PDFs with {AUDIVERIS}" if AUDIVERIS else "Audiveris was not found, so PDFs will be read in the browser, which is slower. Set AUDIVERIS to its path.")
    try:
        ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for j in list(jobs.values()):
            remove(j)
