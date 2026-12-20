"""Photo Curtain render service: the HTTP side. Standard library only.

Contract: apps/editor/PHOTO_RENDER.md. One render at a time; each job runs `render.py` in a child
process with a time limit. Settings come from environment variables (see `Settings`).
"""

import hashlib
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

JOB_ID = re.compile(r'^[A-Za-z0-9_-]{8,64}$')
SCENE_ID = re.compile(r'^[A-Za-z0-9_-]{1,128}$')


class Settings:
    def __init__(self, env=os.environ):
        self.key = env.get('PHOTO_RENDER_KEY', '')
        self.public_url = env.get('PHOTO_RENDER_PUBLIC_URL', '').rstrip('/')
        self.allowed_origin = env.get('PHOTO_RENDER_ORIGIN', '')
        self.data_dir = Path(env.get('PHOTO_RENDER_DATA', '/var/photo-render'))
        self.max_samples = int(env.get('PHOTO_RENDER_SAMPLES', '96'))
        self.job_seconds = int(env.get('PHOTO_RENDER_JOB_SECONDS', '600'))
        self.max_upload = int(env.get('PHOTO_RENDER_MAX_UPLOAD', str(60 * 1024 * 1024)))
        self.keep_seconds = int(env.get('PHOTO_RENDER_KEEP_SECONDS', str(24 * 3600)))
        self.daily_per_scene = int(env.get('PHOTO_RENDER_DAILY_PER_SCENE', '20'))
        self.daily_total = int(env.get('PHOTO_RENDER_DAILY_TOTAL', '200'))
        self.monthly_total = int(env.get('PHOTO_RENDER_MONTHLY_TOTAL', '3000'))
        self.render_command = env.get('PHOTO_RENDER_COMMAND', f'{sys.executable} {Path(__file__).with_name("render.py")}').split()


class Store:
    """Jobs on disk (one folder each) and the render counters, so a restart forgets nothing."""

    def __init__(self, settings, now=time.time):
        self.s, self.now = settings, now
        self.lock = threading.Lock()
        self.jobs = settings.data_dir / 'jobs'
        self.jobs.mkdir(parents=True, exist_ok=True)
        self.counts_file = settings.data_dir / 'counts.json'

    def day(self):
        return time.strftime('%Y-%m-%d', time.gmtime(self.now()))

    def _counts(self):
        try:
            return json.loads(self.counts_file.read_text())
        except (OSError, ValueError):
            return {}

    def reserve(self, scene_id):
        """Count one render, or return why it is refused."""
        with self.lock:
            counts = self._counts()
            day, month = self.day(), self.day()[:7]
            scene_key = f'scene:{day}:{scene_id}'
            if counts.get(scene_key, 0) >= self.s.daily_per_scene:
                return 'daily_limit_for_this_room'
            if counts.get(f'day:{day}', 0) >= self.s.daily_total:
                return 'daily_limit_reached'
            if counts.get(f'month:{month}', 0) >= self.s.monthly_total:
                return 'monthly_limit_reached'
            for key in (scene_key, f'day:{day}', f'month:{month}'):
                counts[key] = counts.get(key, 0) + 1
            counts = {k: v for k, v in counts.items() if k.split(':')[1] in (day, month)}
            self.counts_file.write_text(json.dumps(counts))
            return None

    def path(self, job_id):
        return self.jobs / job_id

    def read(self, job_id):
        try:
            return json.loads((self.path(job_id) / 'job.json').read_text())
        except (OSError, ValueError):
            return None

    def write(self, job_id, job):
        folder = self.path(job_id)
        folder.mkdir(parents=True, exist_ok=True)
        temp = folder / 'job.tmp'
        temp.write_text(json.dumps(job))
        temp.replace(folder / 'job.json')

    def sweep(self):
        """Delete jobs, uploads and pictures older than the keep time."""
        cutoff = self.now() - self.s.keep_seconds
        for folder in self.jobs.iterdir():
            try:
                if folder.stat().st_mtime < cutoff:
                    for item in folder.iterdir():
                        item.unlink()
                    folder.rmdir()
            except OSError:
                continue


def sign(key, job_id):
    return hmac.new(key.encode(), f'upload.{job_id}'.encode(), hashlib.sha256).hexdigest()


def valid_request(body):
    """The job request, checked and trimmed, or None."""
    try:
        pose = body['pose']
        position, quaternion, fov = pose['position'], pose['quaternion'], pose['fov']
        numbers = [*position, *quaternion, fov]
        ok = (
            SCENE_ID.match(str(body['sceneId']))
            and len(position) == 3
            and len(quaternion) == 4
            and all(isinstance(n, (int, float)) and not isinstance(n, bool) and abs(n) < 1e6 for n in numbers)
            and 5 <= fov <= 120
            and isinstance(body['width'], int)
            and isinstance(body['height'], int)
            and 64 <= body['width'] <= 1920
            and 64 <= body['height'] <= 1080
            and isinstance(body['bytes'], int)
            and 0 < body['bytes']
        )
    except (KeyError, TypeError):
        return None
    if not ok:
        return None
    return {
        'sceneId': str(body['sceneId']),
        'pose': {'position': list(position), 'quaternion': list(quaternion), 'fov': fov},
        'width': body['width'],
        'height': body['height'],
        'bytes': body['bytes'],
    }


class Worker(threading.Thread):
    def __init__(self, store):
        super().__init__(daemon=True)
        self.store, self.wake, self.queue = store, threading.Event(), []
        self.qlock = threading.Lock()

    def submit(self, job_id):
        with self.qlock:
            self.queue.append(job_id)
        self.wake.set()

    def run(self):
        while True:
            self.wake.wait(60)
            self.wake.clear()
            self.store.sweep()
            while True:
                with self.qlock:
                    job_id = self.queue.pop(0) if self.queue else None
                if job_id is None:
                    break
                self.render(job_id)

    def render(self, job_id):
        store, s = self.store, self.store.s
        job = store.read(job_id)
        if job is None:
            return
        folder = store.path(job_id)
        store.write(job_id, {**job, 'state': 'rendering'})
        command = [
            *s.render_command,
            '--glb', str(folder / 'room.glb'),
            '--out', str(folder / 'picture.png'),
            '--pose', json.dumps(job['request']['pose']),
            '--width', str(job['request']['width']),
            '--height', str(job['request']['height']),
            '--samples', str(s.max_samples),
        ]
        try:
            done = subprocess.run(command, capture_output=True, timeout=s.job_seconds, text=True)
            if done.returncode == 0 and (folder / 'picture.png').exists():
                store.write(job_id, {**job, 'state': 'done'})
            else:
                print(done.stderr[-2000:], file=sys.stderr)
                store.write(job_id, {**job, 'state': 'failed', 'error': 'The render did not finish.'})
        except subprocess.TimeoutExpired:
            store.write(job_id, {**job, 'state': 'failed', 'error': 'The render took too long.'})
        finally:
            (folder / 'room.glb').unlink(missing_ok=True)


def make_handler(store, worker):
    s = store.s

    class Handler(BaseHTTPRequestHandler):
        server_version = 'photo-render'

        def log_message(self, *args):
            return

        def cors(self):
            if s.allowed_origin and self.headers.get('Origin') == s.allowed_origin:
                self.send_header('Access-Control-Allow-Origin', s.allowed_origin)
                self.send_header('Access-Control-Allow-Methods', 'PUT, OPTIONS')
                self.send_header('Access-Control-Allow-Headers', 'Content-Type')
                self.send_header('Vary', 'Origin')

        def send(self, status, body=b'', content_type='application/json'):
            if isinstance(body, (dict, list)):
                body = json.dumps(body).encode()
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(body)))
            self.send_header('Cache-Control', 'no-store')
            self.cors()
            self.end_headers()
            self.wfile.write(body)

        def authorised(self):
            given = self.headers.get('Authorization', '')
            return bool(s.key) and hmac.compare_digest(given, f'Bearer {s.key}')

        def do_OPTIONS(self):
            self.send(204)

        def do_GET(self):
            path = urlparse(self.path).path
            if path == '/health':
                return self.send(200, {'ok': True})
            if not self.authorised():
                return self.send(401, {'error': 'unauthorized'})
            match = re.fullmatch(r'/jobs/([A-Za-z0-9_-]{8,64})(/image)?', path)
            job = store.read(match.group(1)) if match else None
            if job is None:
                return self.send(404, {'error': 'not_found'})
            if not match.group(2):
                body = {'state': job['state']}
                if job.get('error'):
                    body['error'] = job['error']
                return self.send(200, body)
            picture = store.path(match.group(1)) / 'picture.png'
            if job['state'] != 'done' or not picture.exists():
                return self.send(409, {'error': 'not_ready'})
            self.send(200, picture.read_bytes(), 'image/png')

        def do_POST(self):
            if urlparse(self.path).path != '/jobs':
                return self.send(404, {'error': 'not_found'})
            if not self.authorised():
                return self.send(401, {'error': 'unauthorized'})
            length = int(self.headers.get('Content-Length') or 0)
            if length <= 0 or length > 8192:
                return self.send(400, {'error': 'bad_request'})
            try:
                request = valid_request(json.loads(self.rfile.read(length)))
            except ValueError:
                request = None
            if request is None or request['bytes'] > s.max_upload:
                return self.send(400, {'error': 'bad_request'})
            refused = store.reserve(request['sceneId'])
            if refused:
                return self.send(429, {'error': refused})
            job_id = secrets.token_urlsafe(16)
            store.write(job_id, {'state': 'waiting_for_upload', 'request': request})
            self.send(200, {'jobId': job_id, 'uploadUrl': f'{s.public_url}/upload/{job_id}?sig={sign(s.key, job_id)}'})

        def do_PUT(self):
            parsed = urlparse(self.path)
            match = re.fullmatch(r'/upload/([A-Za-z0-9_-]{8,64})', parsed.path)
            sig = parse_qs(parsed.query).get('sig', [''])[0]
            if not match or not s.key or not hmac.compare_digest(sig, sign(s.key, match.group(1))):
                return self.send(403, {'error': 'forbidden'})
            job_id = match.group(1)
            job = store.read(job_id)
            if job is None or job['state'] != 'waiting_for_upload':
                return self.send(409, {'error': 'not_expecting_a_file'})
            length = int(self.headers.get('Content-Length') or 0)
            if length != job['request']['bytes'] or length > s.max_upload:
                return self.send(400, {'error': 'wrong_size'})
            data = self.rfile.read(length)
            if len(data) != length or data[:4] != b'glTF':
                return self.send(400, {'error': 'not_a_glb'})
            (store.path(job_id) / 'room.glb').write_bytes(data)
            store.write(job_id, {**job, 'state': 'queued'})
            worker.submit(job_id)
            self.send(204)

    return Handler


def serve(settings=None, port=8080):
    s = settings or Settings()
    if len(s.key) < 32 or not s.public_url.startswith('https://') or not s.allowed_origin:
        raise SystemExit('Set PHOTO_RENDER_KEY (32+ characters), PHOTO_RENDER_PUBLIC_URL (https) and PHOTO_RENDER_ORIGIN.')
    store = Store(s)
    worker = Worker(store)
    worker.start()
    ThreadingHTTPServer(('0.0.0.0', port), make_handler(store, worker)).serve_forever()


if __name__ == '__main__':
    serve(port=int(os.environ.get('PORT', '8080')))
