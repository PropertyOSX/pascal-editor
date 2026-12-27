"""Photo Curtain on AWS: the render job. One Fargate task per picture, started by the controller.

Reads jobs/<JOB_ID>/room.glb and request.json from the bucket, draws it with render.py (picture.png) or
turns it into a 3D page with walkthrough.py (walkthrough.html), writes status.json, and deletes the
uploaded room.
"""

import json
import os
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

import boto3

HERE = Path(__file__).parent


def make_walkthrough(glb, page, samples, seconds, on_progress, popen=subprocess.Popen):
    """Run walkthrough.py, passing its progress on. Returns its exit code."""
    job = popen(
        [sys.executable, str(HERE / 'walkthrough.py'), '--glb', str(glb), '--out', str(page), '--samples', samples],
        stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, bufsize=1,
    )
    deadline = time.time() + seconds
    timer = threading.Timer(seconds, job.kill)
    timer.start()
    tail = []
    try:
        for line in job.stdout:
            if line.startswith('PROGRESS '):
                on_progress(float(line.split()[1]))
            elif line.startswith(('BAKED ', 'PAGE ', 'LEVEL ', 'TIME ')):
                print(line, end='', flush=True)
            else:
                tail = [*tail[-40:], line]
        code = job.wait()
    finally:
        timer.cancel()
    if time.time() >= deadline:
        raise subprocess.TimeoutExpired('walkthrough.py', seconds)
    if code != 0:
        print(''.join(tail)[-3000:], file=sys.stderr)
    return code


def main(env=os.environ, s3=None, run=subprocess.run, walk=make_walkthrough):
    bucket, job_id = env['BUCKET'], env['JOB_ID']
    samples = env.get('SAMPLES', '96')
    seconds = int(env.get('JOB_SECONDS', '600'))
    s3 = s3 or boto3.client('s3')
    prefix = f'jobs/{job_id}/'

    def status(state, error=None, **more):
        body = {'state': state, 'updated': time.time(), **({'error': error} if error else {}), **more}
        s3.put_object(Bucket=bucket, Key=prefix + 'status.json', Body=json.dumps(body).encode(), ContentType='application/json')

    try:
        status('rendering')
        request = json.loads(s3.get_object(Bucket=bucket, Key=prefix + 'request.json')['Body'].read())
        look = request.get('look', {'time': 'midday', 'lamps': 'led', 'camera': 'catalogue'})
        with tempfile.TemporaryDirectory() as folder:
            glb, picture = Path(folder, 'room.glb'), Path(folder, 'picture.png')
            s3.download_file(bucket, prefix + 'room.glb', str(glb))
            if request.get('kind') == 'walkthrough':
                page = Path(folder, 'walkthrough.html')
                code = walk(
                    glb, page, env.get('WALKTHROUGH_SAMPLES', '48'), int(env.get('WALKTHROUGH_SECONDS', '1800')),
                    lambda done: status('rendering', progress=round(done, 3)),
                )
                if code != 0 or not page.exists():
                    status('failed', 'Your 3D room could not be made.')
                    return 1
                s3.upload_file(str(page), bucket, prefix + 'walkthrough.html', ExtraArgs={'ContentType': 'text/html; charset=utf-8'})
                status('done', file='walkthrough.html')
                return 0
            done = run(
                [
                    sys.executable, str(HERE / 'render.py'),
                    '--glb', str(glb), '--out', str(picture),
                    '--pose', json.dumps(request['pose']),
                    '--width', str(request['width']), '--height', str(request['height']),
                    '--samples', samples,
                    '--time', look['time'], '--lamps', look['lamps'], '--camera', look['camera'],
                ],
                capture_output=True, text=True, timeout=seconds,
            )
            for line in (getattr(done, 'stdout', '') or '').splitlines():
                if line.startswith('MATERIAL '):
                    print(line)
            if done.returncode != 0 or not picture.exists():
                print(done.stderr[-2000:], file=sys.stderr)
                status('failed', 'The render did not finish.')
                return 1
            s3.upload_file(str(picture), bucket, prefix + 'picture.png', ExtraArgs={'ContentType': 'image/png'})
        status('done')
        return 0
    except subprocess.TimeoutExpired:
        status('failed', 'The render took too long.')
        return 1
    except Exception as error:  # report, never leave the job "rendering"
        print(repr(error), file=sys.stderr)
        status('failed', 'The render did not finish.')
        return 1
    finally:
        try:
            s3.delete_object(Bucket=bucket, Key=prefix + 'room.glb')
        except Exception as error:
            print(repr(error), file=sys.stderr)


if __name__ == '__main__':
    sys.exit(main())
