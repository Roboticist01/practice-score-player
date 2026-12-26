#!/usr/bin/env python3
"""Serves the score player and turns PDFs or pictures of sheet music into MusicXML with Audiveris.

    POST   /api/jobs?pages=1-20,31   the file as the request body (application/octet-stream) -> {"id"}; all pages if left out
    GET    /api/jobs/<id>            {"state", "pages", "read": {page: number of files}, "ahead", "error"}
    GET    /api/jobs/<id>/<page>/<n> file n of a page that has been read, as MusicXML for js/merge.js
    DELETE /api/jobs/<id>            stop the job and delete its files
    GET    /api/health               {"pdf": true} if Audiveris was found

Each job runs up to READERS copies of Audiveris, and each copy takes the next page as soon as it is free.
Only Python's standard library is needed. Settings are environment variables; see the README.
"""
import io, json, os, re, secrets, shutil, signal, subprocess, sys, tempfile, threading, time, urllib.parse
from collections import OrderedDict
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = {"index.html", "style.css", "js", "lib", "sounds", "omr"}
env = os.environ.get
HOST, PORT = env("HOST", "127.0.0.1"), int(env("PORT", "8000"))
MAX_BYTES = int(env("MAX_MB", "300")) * 1024 * 1024
MAX_PAGES, MAX_QUEUE = int(env("MAX_PAGES", "500")), int(env("MAX_QUEUE", "10"))
KEEP, PAGE_SECONDS = int(env("KEEP_MINUTES", "30")) * 60, int(env("PAGE_MINUTES", "10")) * 60


def default_readers():
    """Three for every four processors, if there are 3 GB of memory for each."""
    try:
        memory = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 2**30
        limit = Path("/sys/fs/cgroup/memory.max")  # set for a container
        if limit.is_file() and (text := limit.read_text().strip()).isdigit():
            memory = min(memory, int(text) / 2**30)
    except (ValueError, OSError, AttributeError):
        memory = 6
    return max(1, min(8, (os.cpu_count() or 2) * 3 // 4, int(memory // 3)))


READERS = int(env("READERS", "0")) or default_readers()
ORIGIN = env("ALLOW_ORIGIN", "")
KINDS = [(b"%PDF", ".pdf"), (b"\x89PNG", ".png"), (b"\xff\xd8\xff", ".jpg"), (b"II*\0", ".tif"), (b"MM\0*", ".tif")]


def find_audiveris():
    for p in [env("AUDIVERIS"), shutil.which("Audiveris"), shutil.which("audiveris"), "/opt/audiveris/bin/Audiveris",
              "/Applications/Audiveris.app/Contents/MacOS/Audiveris", r"C:\Program Files\Audiveris\Audiveris.exe"]:
        if p and Path(p).is_file():
            return str(p)


def reader_command():
    """Audiveris's own Java and libraries, with PageReader added. The launcher can only read a whole book at once."""
    top = Path(AUDIVERIS).resolve().parent.parent
    java = next((p for n in ("java", "java.exe") for p in top.rglob("bin/" + n) if p.is_file()), None) or shutil.which("java")
    libs = next((p.parent for p in top.rglob("audiveris.jar")), None)
    if java and libs and PAGES_JAR.is_file():
        return [str(java), "-Xmx" + env("READER_MEMORY", "3g"), "-cp", os.pathsep.join([str(PAGES_JAR), str(libs / "*")])]


PAGES_JAR = ROOT / "omr" / "jars" / "pages.jar"
AUDIVERIS = find_audiveris()
READER = reader_command() if AUDIVERIS else None
jobs, lock, ready = OrderedDict(), threading.Lock(), threading.Condition()
BROKEN = "The converter is not installed correctly. Its log says what is missing."


class Job:
    def __init__(self, data, ext, wanted):
        self.id, self.state, self.error = secrets.token_urlsafe(18), "waiting", ""
        self.dir = Path(tempfile.mkdtemp(prefix="score-"))
        self.file = self.dir / ("score" + ext)
        self.file.write_bytes(data)
        self.wanted, self.queue, self.pages, self.read = wanted, None, 0, {}
        self.guard, self.procs, self.touched = threading.Lock(), set(), time.time()

    def info(self):
        self.touched = time.time()
        waiting = [j for j in list(jobs.values()) if j.state in ("waiting", "working")]
        return {"state": self.state, "pages": self.pages, "read": dict(self.read), "error": self.error,
                "ahead": waiting.index(self) if self in waiting else 0}

    def stop(self):
        started, self.state = self.state != "waiting", "stopped"
        for p in list(self.procs):
            kill(p)
        if not started:
            shutil.rmtree(self.dir, ignore_errors=True)

    def opened(self, pages):
        """The first copy of Audiveris to open the file says how many pages there are."""
        with self.guard:
            if self.queue is None:
                self.pages = pages
                self.queue = [n for n in (self.wanted or range(1, pages + 1)) if n <= pages]
                if len(self.queue) > MAX_PAGES:
                    self.error = f"This is {len(self.queue)} pages, and the limit is {MAX_PAGES} at a time."
                    self.queue = []

    def take(self):
        with self.guard:
            return self.queue.pop(0) if self.queue and self.state == "working" else 0

    def reader(self, number, first):
        """Runs copies of Audiveris until no pages are left. A page that crashes or hangs one is skipped."""
        while self.state == "working":
            page, log = None, []
            home = self.dir / f"home{number}"
            home.mkdir(exist_ok=True)
            proc = subprocess.Popen([*READER, f"-Dscore.results={self.dir}", "Audiveris", "-batch", "-run", "PageReader",
                                     "-output", str(home), "--", str(self.file)],
                                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                                    errors="replace", cwd=self.dir, start_new_session=os.name == "posix")
            self.procs.add(proc)
            if self.state != "working":
                kill(proc)
            timer = threading.Timer(PAGE_SECONDS, kill, [proc])
            timer.start()
            for line in proc.stdout:
                log = log[-60:] + [line]
                if m := re.match(r"(PAGES|DONE) (\d+)(?: (\d+))?$", line):
                    if m[1] == "PAGES":
                        self.opened(int(m[2]))
                        first.set()
                    else:
                        self.read[int(m[2])] = int(m[3])
                    timer.cancel()
                    page = self.take()
                    timer = threading.Timer(PAGE_SECONDS, kill, [proc])
                    timer.start()
                    try:
                        proc.stdin.write(f"{page}\n")
                        proc.stdin.flush()
                    except OSError:
                        break
            proc.wait()
            timer.cancel()
            self.procs.discard(proc)
            first.set()
            if page and self.state == "working":
                sys.stderr.write(f"Page {page} stopped Audiveris:\n" + "".join(log[-15:]))
                self.read[page] = 0
            elif page is None and self.state == "working":
                sys.stderr.write("Audiveris could not open the file:\n" + "".join(log))
                self.error = self.error or (BROKEN if any('Exception in thread "main"' in x or "Could not find" in x for x in log)
                                            else "This file could not be opened. It may be damaged or protected with a password.")
            if not page:
                return

    def run(self):
        first = threading.Event()  # the others start once the number of pages is known
        team = [threading.Thread(target=self.reader, args=(0, first))]
        team[0].start()
        first.wait()
        for k in range(1, min(READERS, len(self.queue or []) + 1)):
            team.append(threading.Thread(target=self.reader, args=(k, first)))
            team[-1].start()
        for t in team:
            t.join()
        if self.state == "working":
            self.state = "failed" if self.error and not self.read else "done"


def kill(proc):
    if proc.poll() is None:
        try:
            os.killpg(proc.pid, signal.SIGKILL) if os.name == "posix" else proc.kill()
        except ProcessLookupError:
            pass


def page_list(text):
    """1-3,7 as [1, 2, 3, 7]."""
    pages = []
    for a, b in re.findall(r"(\d{1,5})(?:-(\d{1,5}))?", text):
        pages += range(max(1, int(a)), int(b or a) + 1)
    return list(dict.fromkeys(pages))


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
            job.state, job.error = "failed", "The converter could not process this file."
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
    if job.state != "waiting" and not job.procs:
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
        m = re.fullmatch(r"/api/jobs/([\w-]+)(?:/(\d+)/(\d+))?", self.path)
        return (jobs.get(m[1]), m[2] and (int(m[2]), int(m[3]))) if m else (None, None)

    def do_OPTIONS(self):
        self.send_response(204)
        self.end_headers()

    def do_GET(self):
        if self.path == "/api/health":
            return self.reply(200, {"pdf": bool(READER), "maxBytes": MAX_BYTES, "readers": READERS})
        if self.path.startswith("/api/"):
            job, n = self.job()
            if not job:
                return self.reply(404, {"error": "That conversion is no longer here. Open the file again."})
            if n is None:
                return self.reply(200, job.info())
            job.touched = time.time()
            if n[1] >= job.read.get(n[0], 0):
                return self.reply(404, {"error": "That page has not been read."})
            return self.reply(200, (job.dir / f"page-{n[0]}-{n[1]}.xml").read_bytes(), "application/vnd.recordare.musicxml+xml")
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
        path, _, query = self.path.partition("?")
        if path != "/api/jobs":
            return self.reply(404, {"error": "Not found."})
        if not READER:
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
            job = Job(data, ext, page_list(urllib.parse.parse_qs(query).get("pages", [""])[0]))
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
    threading.Thread(target=worker, daemon=True).start()
    threading.Thread(target=sweep, daemon=True).start()
    print(f"Score player: http://{'localhost' if HOST in ('127.0.0.1', '0.0.0.0') else HOST}:{PORT}")
    if READER:
        print(f"Reading PDFs with {AUDIVERIS}, {READERS} {'page' if READERS == 1 else 'pages'} at a time")
    elif AUDIVERIS:
        print(f"{AUDIVERIS} was found, but not its Java and libraries, so PDFs will be read in the browser, which is slower.")
    else:
        print("Audiveris was not found, so PDFs will be read in the browser, which is slower. Set AUDIVERIS to its path.")
    try:
        ThreadingHTTPServer((HOST, PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        for j in list(jobs.values()):
            remove(j)
