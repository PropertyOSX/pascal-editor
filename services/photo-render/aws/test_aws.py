import base64
import json
import os
import tempfile
import unittest
from pathlib import Path

from botocore.exceptions import ClientError

os.environ.update(
    BUCKET='b', TABLE='t', CLUSTER='c', TASK_DEFINITION='td', SUBNETS='s1,s2', SECURITY_GROUP='sg',
    KEY_PARAMETER='/key', AWS_REGION='eu-west-2', AWS_DEFAULT_REGION='eu-west-2',
)
import controller  # noqa: E402
import worker  # noqa: E402

KEY = 'k' * 40
CUSTOMER = 'a' * 64
POSE = {'position': [1, 2, 3], 'quaternion': [0, 0, 0, 1], 'fov': 50}
NOW = 1_800_000_000.0


def error(code):
    return ClientError({'Error': {'Code': code}}, 'op')


class S3:
    def __init__(self):
        self.objects = {}

    def put_object(self, Bucket, Key, Body, **_):
        self.objects[Key] = Body

    def get_object(self, Bucket, Key):
        if Key not in self.objects:
            raise error('NoSuchKey')
        data = self.objects[Key]

        class Body:
            def read(_):
                return data

        return {'Body': Body()}

    def head_object(self, Bucket, Key):
        if Key not in self.objects:
            raise error('404')
        return {'ContentLength': len(self.objects[Key])}

    def delete_object(self, Bucket, Key):
        self.objects.pop(Key, None)

    def copy_object(self, Bucket, Key, CopySource):
        if CopySource['Key'] not in self.objects:
            raise error('NoSuchKey')
        self.objects[Key] = self.objects[CopySource['Key']]

    def list_objects_v2(self, Bucket, Prefix):
        found = [{'Key': k} for k in sorted(self.objects) if k.startswith(Prefix)]
        return {'KeyCount': len(found), **({'Contents': found} if found else {})}

    def generate_presigned_url(self, op, Params, ExpiresIn):
        return f'https://{Params["Bucket"]}.s3.eu-west-2.amazonaws.com/{Params["Key"]}?op={op}&exp={ExpiresIn}'

    def download_file(self, Bucket, Key, path):
        Path(path).write_bytes(self.objects[Key])

    def upload_file(self, path, Bucket, Key, ExtraArgs=None):
        self.objects[Key] = Path(path).read_bytes()


class Dynamo:
    def __init__(self):
        self.counts, self.items = {}, set()

    def transact_write_items(self, TransactItems):
        reasons, failed = [], False
        for item in TransactItems:
            u = item['Update']
            pk, limit = u['Key']['pk']['S'], int(u['ExpressionAttributeValues'][':max']['N'])
            bad = self.counts.get(pk, 0) >= limit
            failed |= bad
            reasons.append({'Code': 'ConditionalCheckFailed' if bad else 'None'})
        if failed:
            raise ClientError({'Error': {'Code': 'TransactionCanceledException'}, 'CancellationReasons': reasons}, 'op')
        for item in TransactItems:
            pk = item['Update']['Key']['pk']['S']
            self.counts[pk] = self.counts.get(pk, 0) + 1

    def put_item(self, TableName, Item, ConditionExpression):
        pk = Item['pk']['S']
        if pk in self.items:
            raise error('ConditionalCheckFailedException')
        self.items.add(pk)

    def delete_item(self, TableName, Key):
        self.items.discard(Key['pk']['S'])


class Ecs:
    def __init__(self):
        self.runs, self.full = [], False

    def run_task(self, **kw):
        if self.full:
            return {'tasks': [], 'failures': [{'reason': 'RESOURCE:CPU'}]}
        self.runs.append(kw)
        return {'tasks': [{'taskArn': 'arn'}], 'failures': []}


class Ssm:
    def get_parameter(self, Name, WithDecryption):
        return {'Parameter': {'Value': KEY}}


def fresh():
    controller._key.clear()
    controller.aws._made.update(s3=S3(), dynamodb=Dynamo(), ecs=Ecs(), ssm=Ssm())
    return controller.aws


def http(method, path, body=None, key=KEY, now=NOW, query=None):
    event = {
        'queryStringParameters': query,
        'requestContext': {'http': {'method': method}},
        'rawPath': path,
        'headers': {'authorization': f'Bearer {key}'} if key else {},
        'body': json.dumps(body) if body is not None else '',
    }
    return controller.handler(event, now=now)


def job_body(**over):
    return {'sceneId': 'room1', 'customer': CUSTOMER, 'pose': POSE, 'width': 640, 'height': 360, 'bytes': 100, **over}


def uploaded(aws, job_id, size=100, now=NOW):
    aws.s3.objects[f'jobs/{job_id}/room.glb'] = b'glTF' + b'\0' * (size - 4)
    controller.handler({'Records': [{'s3': {'object': {'key': f'jobs/{job_id}/room.glb'}}}]}, now=now)


class Controller(unittest.TestCase):
    def test_full_job(self):
        aws = fresh()
        made = http('POST', '/jobs', job_body())
        self.assertEqual(made['statusCode'], 200)
        job = json.loads(made['body'])
        self.assertRegex(job['jobId'], r'^[A-Za-z0-9_-]{8,64}$')
        self.assertTrue(job['uploadUrl'].startswith('https://b.s3.eu-west-2.amazonaws.com/jobs/'))
        self.assertEqual(json.loads(http('GET', f'/jobs/{job["jobId"]}')['body'])['state'], 'waiting_for_upload')
        uploaded(aws, job['jobId'])
        self.assertEqual(len(aws.ecs.runs), 1)
        env = {e['name']: e['value'] for e in aws.ecs.runs[0]['overrides']['containerOverrides'][0]['environment']}
        self.assertEqual(env, {'JOB_ID': job['jobId'], 'BUCKET': 'b'})
        self.assertEqual(json.loads(http('GET', f'/jobs/{job["jobId"]}')['body'])['state'], 'queued')
        self.assertEqual(len(aws.ecs.runs), 1, 'a status check must not start a second task')
        self.assertEqual(http('GET', f'/jobs/{job["jobId"]}/image')['statusCode'], 409)
        aws.s3.objects[f'jobs/{job["jobId"]}/status.json'] = json.dumps({'state': 'done', 'updated': NOW, 'render': 'r'}).encode()
        image = http('GET', f'/jobs/{job["jobId"]}/image')
        self.assertEqual(image['statusCode'], 302)
        self.assertIn('amazonaws.com', image['headers']['location'])

    def test_needs_the_key(self):
        fresh()
        self.assertEqual(http('POST', '/jobs', job_body(), key=None)['statusCode'], 401)
        self.assertEqual(http('POST', '/jobs', job_body(), key='wrong')['statusCode'], 401)
        self.assertEqual(http('GET', '/health', key=None)['statusCode'], 200)

    def test_bad_requests(self):
        fresh()
        for over in (
            {'width': 5000}, {'height': 10}, {'bytes': 0}, {'bytes': 10**9}, {'sceneId': '../x'},
            {'customer': 'nope'}, {'pose': {**POSE, 'fov': 300}}, {'pose': {**POSE, 'position': [1]}},
            {'width': True},
        ):
            self.assertEqual(http('POST', '/jobs', job_body(**over))['statusCode'], 400, over)

    def test_the_chosen_look_is_kept_and_an_unknown_one_is_refused(self):
        aws = fresh()
        look = {'time': 'evening', 'lamps': 'warm', 'camera': 'studio'}
        job_id = json.loads(http('POST', '/jobs', job_body(look=look))['body'])['jobId']
        self.assertEqual(json.loads(aws.s3.objects[f'jobs/{job_id}/request.json'])['look'], look)
        plain = json.loads(http('POST', '/jobs', job_body())['body'])['jobId']
        self.assertEqual(
            json.loads(aws.s3.objects[f'jobs/{plain}/request.json'])['look'],
            {'time': 'midday', 'lamps': 'led', 'camera': 'catalogue'},
        )
        for bad in ({'time': 'dawn'}, {'lamps': 5}, {'camera': 'drone'}, {'extra': 1}):
            self.assertEqual(http('POST', '/jobs', job_body(look=bad))['statusCode'], 400, bad)

    def test_five_a_day_per_customer_then_other_customers_and_next_day_still_work(self):
        fresh()
        for _ in range(5):
            self.assertEqual(http('POST', '/jobs', job_body())['statusCode'], 200)
        sixth = http('POST', '/jobs', job_body())
        self.assertEqual((sixth['statusCode'], json.loads(sixth['body'])['error']), (429, 'daily_limit_for_this_customer'))
        self.assertEqual(http('POST', '/jobs', job_body(customer='b' * 64))['statusCode'], 200)
        self.assertEqual(http('POST', '/jobs', job_body(), now=NOW + 86400)['statusCode'], 200)

    def test_overall_daily_and_monthly_caps(self):
        fresh()
        os.environ.update(DAILY_TOTAL='2', MONTHLY_TOTAL='3')
        try:
            self.assertEqual(http('POST', '/jobs', job_body(customer='1' * 64))['statusCode'], 200)
            self.assertEqual(http('POST', '/jobs', job_body(customer='2' * 64))['statusCode'], 200)
            r = http('POST', '/jobs', job_body(customer='3' * 64))
            self.assertEqual(json.loads(r['body'])['error'], 'daily_limit_reached')
            self.assertEqual(http('POST', '/jobs', job_body(customer='3' * 64), now=NOW + 86400)['statusCode'], 200)
            r = http('POST', '/jobs', job_body(customer='4' * 64), now=NOW + 2 * 86400)
            self.assertEqual(json.loads(r['body'])['error'], 'monthly_limit_reached')
        finally:
            del os.environ['DAILY_TOTAL'], os.environ['MONTHLY_TOTAL']

    def test_a_refused_job_does_not_use_up_the_other_counters(self):
        aws = fresh()
        for _ in range(5):
            http('POST', '/jobs', job_body())
        before = dict(aws.dynamodb.counts)
        http('POST', '/jobs', job_body())
        self.assertEqual(aws.dynamodb.counts, before)

    def test_full_capacity_waits_and_a_later_check_starts_it(self):
        aws = fresh()
        job_id = json.loads(http('POST', '/jobs', job_body())['body'])['jobId']
        aws.ecs.full = True
        uploaded(aws, job_id)
        self.assertEqual(aws.ecs.runs, [])
        self.assertEqual(json.loads(http('GET', f'/jobs/{job_id}')['body'])['state'], 'queued')
        aws.ecs.full = False
        http('GET', f'/jobs/{job_id}')
        self.assertEqual(len(aws.ecs.runs), 1)

    def test_oversized_upload_is_deleted_and_fails(self):
        aws = fresh()
        os.environ['MAX_UPLOAD'] = '50'
        try:
            job_id = json.loads(http('POST', '/jobs', job_body(bytes=40))['body'])['jobId']
            uploaded(aws, job_id, size=100)
        finally:
            del os.environ['MAX_UPLOAD']
        self.assertNotIn(f'jobs/{job_id}/room.glb', aws.s3.objects)
        self.assertEqual(json.loads(http('GET', f'/jobs/{job_id}')['body'])['state'], 'failed')
        self.assertEqual(aws.ecs.runs, [])

    def test_a_stuck_job_is_reported_failed(self):
        aws = fresh()
        job_id = json.loads(http('POST', '/jobs', job_body())['body'])['jobId']
        uploaded(aws, job_id)
        late = json.loads(http('GET', f'/jobs/{job_id}', now=NOW + 3700)['body'])
        self.assertEqual(late['state'], 'failed')

    def test_a_walkthrough_uses_the_smaller_machine_and_serves_its_page(self):
        aws = fresh()
        job = json.loads(http('POST', '/jobs', job_body(kind='walkthrough'))['body'])['jobId']
        uploaded(aws, job)
        self.assertEqual(aws.ecs.runs[-1]['overrides']['cpu'], '8192')
        key = f'jobs/{job}/status.json'
        aws.s3.objects[key] = json.dumps({'state': 'rendering', 'updated': NOW, 'progress': 0.4}).encode()
        self.assertEqual(json.loads(http('GET', f'/jobs/{job}')['body']), {'state': 'rendering', 'progress': 0.4})
        aws.s3.objects[key] = json.dumps({'state': 'done', 'updated': NOW, 'render': f'1800000000.walkthrough.room1.{job}'}).encode()
        self.assertIn('page.html', http('GET', f'/jobs/{job}/image')['headers']['location'])

    def test_stray_files_do_not_start_anything(self):
        aws = fresh()
        controller.handler({'Records': [{'s3': {'object': {'key': 'jobs/abcdefgh12/picture.png'}}}]}, now=NOW)
        controller.handler({'Records': [{'s3': {'object': {'key': 'jobs/abcdefgh12/room.glb'}}}]}, now=NOW)
        self.assertEqual(aws.ecs.runs, [])


    def test_a_finished_room_opens_only_for_its_owner(self):
        fresh()
        job = json.loads(http('POST', '/jobs', job_body())['body'])['jobId']
        for path in (f'/jobs/{job}', f'/jobs/{job}/image'):
            self.assertEqual(http('GET', path, query={'customer': 'b' * 64})['statusCode'], 404)
        self.assertEqual(http('GET', f'/jobs/{job}', query={'customer': CUSTOMER})['statusCode'], 200)


RENDER = f'1800000000.walkthrough.room-1.{"j" * 22}'


class Renders(unittest.TestCase):
    def test_a_customer_sees_their_own_newest_first(self):
        aws = fresh()
        older = f'1700000000.photo.room-2.{"k" * 22}'
        aws.s3.objects.update({
            f'renders/{CUSTOMER}/{older}/picture.png': b'x', f'renders/{CUSTOMER}/{RENDER}/page.html': b'x',
            f'renders/{CUSTOMER}/{RENDER}/thumb.jpg': b'x', f'renders/{"b" * 64}/{RENDER}/page.html': b'x',
        })
        found = json.loads(http('GET', f'/renders/{CUSTOMER}')['body'])['renders']
        self.assertEqual([(r['id'], r['kind'], r['sceneId'], r['thumb']) for r in found], [(RENDER, 'walkthrough', 'room-1', True), (older, 'photo', 'room-2', False)])

    def test_download_carries_a_safe_name(self):
        aws = fresh()
        asked = {}
        aws.s3.generate_presigned_url = lambda op, Params, ExpiresIn: asked.update(Params) or 'https://x'
        http('GET', f'/renders/{CUSTOMER}/{RENDER}/page', query={'save_as': 'Moh\'s "room"\r\n'})
        self.assertEqual(asked['ResponseContentDisposition'], 'attachment; filename="Mohs room.html"')
        self.assertEqual(http('GET', f'/renders/{CUSTOMER}/{RENDER}/request')['statusCode'], 404)
        self.assertEqual(http('GET', f'/renders/{CUSTOMER}/not.a.render/page')['statusCode'], 404)

    def test_small_picture_only_for_a_render_that_exists(self):
        aws = fresh()
        body = {'jpeg': base64.b64encode(b'\xff\xd8\xffok').decode()}
        path = f'/renders/{CUSTOMER}/{RENDER}/thumb'
        self.assertEqual(http('POST', path, body)['statusCode'], 400)
        aws.s3.objects[f'renders/{CUSTOMER}/{RENDER}/page.html'] = b'x'
        self.assertEqual(http('POST', path, {'jpeg': 'PGh0bWw+'})['statusCode'], 400)
        self.assertEqual(http('POST', path, body)['statusCode'], 200)
        self.assertEqual(aws.s3.objects[f'renders/{CUSTOMER}/{RENDER}/thumb.jpg'], b'\xff\xd8\xffok')

    def test_delete_removes_that_render_only(self):
        aws = fresh()
        aws.s3.objects.update({f'renders/{CUSTOMER}/{RENDER}/page.html': b'x', f'renders/{CUSTOMER}/{RENDER}2/page.html': b'x'})
        self.assertEqual(http('DELETE', f'/renders/{CUSTOMER}/{RENDER}')['statusCode'], 200)
        self.assertEqual(list(aws.s3.objects), [f'renders/{CUSTOMER}/{RENDER}2/page.html'])


DESIGN = f'/designs/{CUSTOMER}/design-one'
FOLDER = f'designs/{CUSTOMER}/design-one/'


class Designs(unittest.TestCase):
    def test_upload_make_and_fetch(self):
        aws = fresh()
        link = json.loads(http('POST', DESIGN, {'type': 'image/png', 'bytes': 9})['body'])['uploadUrl']
        self.assertIn(FOLDER + 'original', link)
        self.assertEqual(http('POST', DESIGN + '/make', {'a': 1})['statusCode'], 409, 'nothing to make before the picture arrives')
        aws.s3.objects[FOLDER + 'original'] = b'x' * 9
        self.assertEqual(http('POST', DESIGN + '/make', {'a': 1})['statusCode'], 200)
        self.assertEqual(json.loads(aws.s3.objects[FOLDER + 'spec.json']), {'a': 1})
        env = {e['name']: e['value'] for e in aws.ecs.runs[0]['overrides']['containerOverrides'][0]['environment']}
        self.assertEqual(env, {'DESIGN': f'{CUSTOMER}/design-one', 'BUCKET': 'b'})
        self.assertEqual(json.loads(http('GET', DESIGN)['body']), {'state': 'queued'})
        self.assertEqual(len(aws.ecs.runs), 1)
        self.assertEqual(http('POST', DESIGN + '/make', {'a': 2})['statusCode'], 409, 'a made design never changes')
        self.assertIn('preview-tiles.jpg', http('GET', DESIGN + '/file/preview-tiles.jpg')['headers']['location'])
        self.assertEqual(http('GET', DESIGN + '/file/spec.json')['statusCode'], 404)

    def test_needs_the_key_a_real_picture_type_and_a_sane_size(self):
        fresh()
        self.assertEqual(http('GET', DESIGN, key='wrong')['statusCode'], 401)
        for body in ({'type': 'image/svg+xml', 'bytes': 9}, {'type': 'image/png', 'bytes': 10**9}, {}):
            self.assertEqual(http('POST', DESIGN, body)['statusCode'], 400)

    def test_a_new_design_can_reuse_an_earlier_picture_of_the_same_customer_only(self):
        aws = fresh()
        aws.s3.objects[FOLDER + 'original'] = b'mine'
        self.assertEqual(http('POST', f'/designs/{CUSTOMER}/design-two', {'from': 'design-one'})['statusCode'], 200)
        self.assertEqual(aws.s3.objects[f'designs/{CUSTOMER}/design-two/original'], b'mine')
        self.assertEqual(http('POST', f'/designs/{"b" * 64}/design-two', {'from': 'design-one'})['statusCode'], 404)

    def test_designs_have_their_own_daily_limit(self):
        aws = fresh()
        for i in range(11):
            aws.s3.objects[f'designs/{CUSTOMER}/design-{i:02}/original'] = b'x'
            made = http('POST', f'/designs/{CUSTOMER}/design-{i:02}/make', {})
            self.assertEqual(made['statusCode'], 200 if i < 10 else 429)
        self.assertEqual(http('POST', '/jobs', job_body())['statusCode'], 200)

    def test_delete_removes_everything_of_that_design_only(self):
        aws = fresh()
        aws.s3.objects.update({FOLDER + 'original': b'x', FOLDER + 'tiles.zip': b'x', f'designs/{CUSTOMER}/design-one-more/original': b'x'})
        self.assertEqual(http('DELETE', DESIGN)['statusCode'], 200)
        self.assertEqual(list(aws.s3.objects), [f'designs/{CUSTOMER}/design-one-more/original'])


class DesignWorker(unittest.TestCase):
    def make(self, code=0, deleted=False):
        s3 = S3()
        s3.objects.update({FOLDER + 'original': b'x', FOLDER + 'spec.json': b'{}'})

        def tool(command, seconds, on_progress):
            out = Path(command[-1])
            out.mkdir()
            if code == 0:
                (out / 'result.json').write_text('{"quality": "good"}')
                (out / 'preview-mural.jpg').write_bytes(b'j')
            on_progress(0.5)
            if deleted:
                s3.objects.clear()
            return code

        worker.make_design({'BUCKET': 'b', 'DESIGN': f'{CUSTOMER}/design-one'}, s3, tool)
        return s3.objects

    def test_finished_files_are_kept_beside_the_original(self):
        files = self.make()
        self.assertEqual(json.loads(files[FOLDER + 'status.json'])['result'], {'quality': 'good'})
        self.assertIn(FOLDER + 'preview-mural.jpg', files)
        self.assertIn(FOLDER + 'original', files)

    def test_a_bad_picture_is_reported(self):
        self.assertEqual(json.loads(self.make(code=1)[FOLDER + 'status.json'])['state'], 'failed')

    def test_a_design_deleted_while_being_made_leaves_nothing(self):
        self.assertEqual(self.make(deleted=True), {})


class Worker(unittest.TestCase):
    def setup(self):
        s3 = S3()
        s3.objects['jobs/job-one1/request.json'] = json.dumps({'customer': CUSTOMER, 'sceneId': 'room1', 'pose': POSE, 'width': 640, 'height': 360}).encode()
        s3.objects['jobs/job-one1/room.glb'] = b'glTF' + b'\0' * 10
        return s3

    def test_success_uploads_the_picture_and_deletes_the_room(self):
        s3 = self.setup()

        def run(command, **_):
            self.assertEqual(command[command.index('--samples') + 1], '96')
            self.assertEqual(command[command.index('--time') + 1 :], ['midday', '--lamps', 'led', '--camera', 'catalogue'])
            Path(command[command.index('--out') + 1]).write_bytes(b'PNG')

            class Done:
                returncode, stderr = 0, ''

            return Done()

        self.assertEqual(worker.main({'BUCKET': 'b', 'JOB_ID': 'job-one1'}, s3, run), 0)
        name = json.loads(s3.objects['jobs/job-one1/status.json'])['render']
        self.assertRegex(name, controller.RENDER_NAME)
        self.assertEqual(s3.objects[f'renders/{CUSTOMER}/{name}/picture.png'], b'PNG')
        self.assertNotIn('jobs/job-one1/room.glb', s3.objects)
        self.assertEqual(json.loads(s3.objects['jobs/job-one1/status.json'])['state'], 'done')

    def test_the_chosen_look_reaches_the_renderer(self):
        s3 = self.setup()
        s3.objects['jobs/job-one1/request.json'] = json.dumps(
            {'customer': CUSTOMER, 'sceneId': 'room1', 'pose': POSE, 'width': 640, 'height': 360, 'look': {'time': 'night', 'lamps': 'spots', 'camera': 'studio'}}
        ).encode()
        seen = []

        def run(command, **_):
            seen.append(command[command.index('--time') + 1 :])
            Path(command[command.index('--out') + 1]).write_bytes(b'PNG')

            class Done:
                returncode, stderr = 0, ''

            return Done()

        worker.main({'BUCKET': 'b', 'JOB_ID': 'job-one1'}, s3, run)
        self.assertEqual(seen, [['night', '--lamps', 'spots', '--camera', 'studio']])

    def test_failure_and_timeout_are_reported_and_the_room_is_still_deleted(self):
        for how in ('exit', 'timeout'):
            s3 = self.setup()

            def run(command, **_):
                if how == 'timeout':
                    import subprocess

                    raise subprocess.TimeoutExpired(command, 1)

                class Done:
                    returncode, stderr = 1, 'boom'

                return Done()

            self.assertEqual(worker.main({'BUCKET': 'b', 'JOB_ID': 'job-one1'}, s3, run), 1)
            self.assertEqual(json.loads(s3.objects['jobs/job-one1/status.json'])['state'], 'failed')
            self.assertNotIn('jobs/job-one1/room.glb', s3.objects)


    def test_a_walkthrough_reports_progress_and_uploads_its_page(self):
        s3 = self.setup()
        s3.objects['jobs/job-one1/request.json'] = json.dumps({'customer': CUSTOMER, 'sceneId': 'room1', 'pose': POSE, 'width': 640, 'height': 360, 'kind': 'walkthrough'}).encode()
        seen = []

        def walk(_glb, page, _samples, _seconds, on_progress):
            on_progress(0.5)
            seen.append(json.loads(s3.objects['jobs/job-one1/status.json'])['progress'])
            Path(page).write_text('<html>')
            return 0

        self.assertEqual(worker.main({'BUCKET': 'b', 'JOB_ID': 'job-one1'}, s3, None, walk), 0)
        self.assertEqual(seen, [0.5])
        name = json.loads(s3.objects['jobs/job-one1/status.json'])['render']
        self.assertRegex(name, r'^\d+\.walkthrough\.room1\.job-one1$')
        self.assertEqual(s3.objects[f'renders/{CUSTOMER}/{name}/page.html'], b'<html>')
        self.assertNotIn('jobs/job-one1/room.glb', s3.objects)


if __name__ == '__main__':
    unittest.main()
