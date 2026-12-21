"""Photo Curtain on AWS: the render job. One Fargate task per picture, started by the controller.

Reads jobs/<JOB_ID>/room.glb and request.json from the bucket, draws it with render.py, writes
picture.png and status.json, and deletes the uploaded room.
"""

import json
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import boto3

HERE = Path(__file__).parent


def main(env=os.environ, s3=None, run=subprocess.run):
    bucket, job_id = env['BUCKET'], env['JOB_ID']
    samples = env.get('SAMPLES', '96')
    seconds = int(env.get('JOB_SECONDS', '600'))
    s3 = s3 or boto3.client('s3')
    prefix = f'jobs/{job_id}/'

    def status(state, error=None):
        body = {'state': state, 'updated': time.time(), **({'error': error} if error else {})}
        s3.put_object(Bucket=bucket, Key=prefix + 'status.json', Body=json.dumps(body).encode(), ContentType='application/json')

    try:
        status('rendering')
        request = json.loads(s3.get_object(Bucket=bucket, Key=prefix + 'request.json')['Body'].read())
        look = request.get('look', {'time': 'midday', 'lamps': 'led', 'camera': 'catalogue'})
        with tempfile.TemporaryDirectory() as folder:
            glb, picture = Path(folder, 'room.glb'), Path(folder, 'picture.png')
            s3.download_file(bucket, prefix + 'room.glb', str(glb))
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
