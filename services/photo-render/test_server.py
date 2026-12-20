import json
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import server

KEY = 'k' * 40
FAKE = Path(tempfile.mkdtemp()) / 'fake_render.py'
FAKE.write_text(
    'import sys\n'
    'a=dict(zip(sys.argv[1::2],sys.argv[2::2]))\n'
    'open(a["--out"],"wb").write(b"\\x89PNG fake "+a["--samples"].encode())\n'
)
GLB = b'glTF' + b'\0' * 60
POSE = {'position': [1, 2, 3], 'quaternion': [0, 0, 0, 1], 'fov': 50}


def settings(**over):
    env = {
        'PHOTO_RENDER_KEY': KEY,
        'PHOTO_RENDER_PUBLIC_URL': 'https://render.example',
        'PHOTO_RENDER_ORIGIN': 'https://studio.example',
        'PHOTO_RENDER_DATA': tempfile.mkdtemp(),
        'PHOTO_RENDER_COMMAND': f'{sys.executable} {FAKE}',
        **over,
    }
    return server.Settings(env)


class Running:
    def __init__(self, **over):
        self.s = settings(**over)
        self.store = server.Store(self.s)
        self.worker = server.Worker(self.store)
        self.worker.start()
        self.http = ThreadingHTTPServer(('127.0.0.1', 0), server.make_handler(self.store, self.worker))
        threading.Thread(target=self.http.serve_forever, daemon=True).start()
        self.base = f'http://127.0.0.1:{self.http.server_port}'

    def call(self, method, path, body=None, headers=None, raw=None):
        data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
        request = urllib.request.Request(self.base + path, data=data, method=method, headers=headers or {})
        try:
            with urllib.request.urlopen(request) as response:
                return response.status, response.read(), response.headers
        except urllib.error.HTTPError as error:
            return error.code, error.read(), error.headers

    def auth(self):
        return {'Authorization': f'Bearer {KEY}'}

    def job(self, scene='room1', **over):
        body = {'sceneId': scene, 'pose': POSE, 'width': 640, 'height': 360, 'bytes': len(GLB), **over}
        return self.call('POST', '/jobs', body, self.auth())

    def upload(self, job_id, data=GLB, sig=None):
        sig = sig or server.sign(KEY, job_id)
        return self.call('PUT', f'/upload/{job_id}?sig={sig}', raw=data, headers={'Content-Type': 'model/gltf-binary'})

    def wait(self, job_id, want, seconds=10):
        end = time.time() + seconds
        while time.time() < end:
            _, body, _ = self.call('GET', f'/jobs/{job_id}', headers=self.auth())
            if json.loads(body)['state'] == want:
                return True
            time.sleep(0.1)
        return False


class Service(unittest.TestCase):
    def test_full_job_returns_the_picture_with_the_sample_cap(self):
        r = Running(PHOTO_RENDER_SAMPLES='96')
        status, body, _ = r.job()
        self.assertEqual(status, 200)
        job = json.loads(body)
        self.assertRegex(job['jobId'], r'^[A-Za-z0-9_-]{8,64}$')
        self.assertTrue(job['uploadUrl'].startswith('https://render.example/upload/'))
        self.assertEqual(r.upload(job['jobId'])[0], 204)
        self.assertTrue(r.wait(job['jobId'], 'done'))
        status, image, headers = r.call('GET', f'/jobs/{job["jobId"]}/image', headers=r.auth())
        self.assertEqual((status, headers['Content-Type']), (200, 'image/png'))
        self.assertTrue(image.endswith(b'96'))
        self.assertFalse((r.store.path(job['jobId']) / 'room.glb').exists())

    def test_everything_but_the_upload_needs_the_key(self):
        r = Running()
        self.assertEqual(r.call('POST', '/jobs', {}, {})[0], 401)
        self.assertEqual(r.call('POST', '/jobs', {}, {'Authorization': 'Bearer nope'})[0], 401)
        self.assertEqual(r.call('GET', '/jobs/abcdefgh12', headers={})[0], 401)
        self.assertEqual(r.call('GET', '/health')[0], 200)

    def test_bad_requests_are_refused(self):
        r = Running()
        for over in (
            {'width': 5000},
            {'height': 10},
            {'bytes': 0},
            {'bytes': 10**9},
            {'sceneId': '../x'},
            {'pose': {**POSE, 'fov': 300}},
            {'pose': {**POSE, 'position': [1, 2]}},
            {'pose': {**POSE, 'quaternion': [0, 0, 0, 'x']}},
        ):
            self.assertEqual(r.job(**over)[0], 400, over)

    def test_upload_needs_the_signed_link_the_right_size_and_a_glb(self):
        r = Running()
        job_id = json.loads(r.job()[1])['jobId']
        self.assertEqual(r.upload(job_id, sig='0' * 64)[0], 403)
        self.assertEqual(r.upload(job_id, data=GLB + b'x')[0], 400)
        self.assertEqual(r.upload(job_id, data=b'PK\x03\x04' + b'\0' * 60)[0], 400)
        self.assertEqual(r.upload(job_id)[0], 204)
        self.assertEqual(r.upload(job_id)[0], 409)

    def test_limits_per_room_per_day_and_per_month(self):
        r = Running(PHOTO_RENDER_DAILY_PER_SCENE='2', PHOTO_RENDER_DAILY_TOTAL='3', PHOTO_RENDER_MONTHLY_TOTAL='100')
        self.assertEqual(r.job('a')[0], 200)
        self.assertEqual(r.job('a')[0], 200)
        status, body, _ = r.job('a')
        self.assertEqual((status, json.loads(body)['error']), (429, 'daily_limit_for_this_room'))
        self.assertEqual(r.job('b')[0], 200)
        self.assertEqual(json.loads(r.job('c')[1])['error'], 'daily_limit_reached')
        m = Running(PHOTO_RENDER_MONTHLY_TOTAL='1')
        self.assertEqual(m.job('a')[0], 200)
        self.assertEqual(json.loads(m.job('b')[1])['error'], 'monthly_limit_reached')

    def test_a_slow_render_is_stopped(self):
        slow = Path(tempfile.mkdtemp()) / 'slow.py'
        slow.write_text('import time\ntime.sleep(30)\n')
        r = Running(PHOTO_RENDER_COMMAND=f'{sys.executable} {slow}', PHOTO_RENDER_JOB_SECONDS='1')
        job_id = json.loads(r.job()[1])['jobId']
        r.upload(job_id)
        self.assertTrue(r.wait(job_id, 'failed'))
        self.assertEqual(r.call('GET', f'/jobs/{job_id}/image', headers=r.auth())[0], 409)

    def test_old_jobs_and_pictures_are_deleted(self):
        r = Running(PHOTO_RENDER_KEEP_SECONDS='3600')
        job_id = json.loads(r.job()[1])['jobId']
        r.upload(job_id)
        self.assertTrue(r.wait(job_id, 'done'))
        r.store.now = lambda: time.time() + 7200
        r.store.sweep()
        self.assertFalse(r.store.path(job_id).exists())
        self.assertEqual(r.call('GET', f'/jobs/{job_id}', headers=r.auth())[0], 404)

    def test_the_browser_may_upload_only_from_the_studio_origin(self):
        r = Running()
        _, _, ok = r.call('OPTIONS', '/upload/abcdefgh12', headers={'Origin': 'https://studio.example'})
        _, _, other = r.call('OPTIONS', '/upload/abcdefgh12', headers={'Origin': 'https://evil.example'})
        self.assertEqual(ok['Access-Control-Allow-Origin'], 'https://studio.example')
        self.assertIsNone(other['Access-Control-Allow-Origin'])


if __name__ == '__main__':
    unittest.main()
