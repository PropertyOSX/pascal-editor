"""Photo Curtain on AWS: the controller (one Lambda behind a function URL, plus an S3 trigger).

Jobs live in S3 under jobs/<id>/ (request.json, status.json, room.glb, picture.png); the counters
live in DynamoDB. Each render runs as its own Fargate task (worker.py), so nothing runs, or is
billed, between pictures. Contract: apps/editor/PHOTO_RENDER.md.

Customers' wall designs live under designs/<customer>/<id>/ and are kept until the customer deletes them
(original, spec.json, status.json and the finished files). Finished renders are kept the same way under
renders/<customer>/<time>.<kind>.<room>.<job>/ (page.html or picture.png, and thumb.jpg). Only the studio, holding the key, can ask for them.
"""

import base64
import hmac
import json
import os
import re
import secrets
import time

import boto3
from botocore.config import Config
from botocore.exceptions import ClientError

JOB_ID = re.compile(r'^[A-Za-z0-9_-]{8,64}$')
SCENE_ID = re.compile(r'^[A-Za-z0-9_-]{1,128}$')
CUSTOMER = re.compile(r'^[a-f0-9]{64}$')
DESIGN_PATH = re.compile(r'/designs/([a-f0-9]{64})/([A-Za-z0-9_-]{8,64})(?:/(make|file)(?:/([a-z0-9.-]{1,40}))?)?')
DESIGN_FILES = {
    'picture.jpg': 'image/jpeg', 'preview-mural.jpg': 'image/jpeg', 'preview-wallprint.jpg': 'image/jpeg',
    'preview-tiles.jpg': 'image/jpeg', 'preview-mosaic.jpg': 'image/jpeg', 'wall-print.jpg': 'image/jpeg',
    'mural-panels.zip': 'application/zip', 'tiles.zip': 'application/zip', 'mosaic.zip': 'application/zip',
}
RENDER_PATH = re.compile(r'/renders/([a-f0-9]{64})(?:/([A-Za-z0-9._-]{8,200})(?:/([a-z]{1,10}))?)?')
RENDER_NAME = re.compile(r'(\d{9,11})\.(walkthrough|photo)\.([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{8,64})')
RENDER_FILES = {
    'page': ('page.html', 'text/html; charset=utf-8'), 'picture': ('picture.png', 'image/png'), 'thumb': ('thumb.jpg', 'image/jpeg'),
}
MAX_THUMB = 150_000
PICTURE_TYPES = ('image/jpeg', 'image/png', 'image/webp')


def settings():
    env = os.environ
    return {
        'bucket': env['BUCKET'],
        'table': env['TABLE'],
        'cluster': env['CLUSTER'],
        'task': env['TASK_DEFINITION'],
        'subnets': env['SUBNETS'].split(','),
        'security_group': env['SECURITY_GROUP'],
        'key_parameter': env['KEY_PARAMETER'],
        'per_customer': int(env.get('DAILY_PER_CUSTOMER', '5')),
        'daily_total': int(env.get('DAILY_TOTAL', '100')),
        'monthly_total': int(env.get('MONTHLY_TOTAL', '1000')),
        'max_upload': int(env.get('MAX_UPLOAD', str(60 * 1024 * 1024))),
        'job_seconds': int(env.get('JOB_SECONDS', '900')),
        'max_picture': int(env.get('MAX_PICTURE', str(40 * 1024 * 1024))),
        'designs_per_customer': int(env.get('DESIGNS_PER_CUSTOMER', '10')),
        'designs_daily': int(env.get('DESIGNS_DAILY', '100')),
        'designs_monthly': int(env.get('DESIGNS_MONTHLY', '1000')),
    }


class Clients:
    """boto3 clients, made on first use so tests can replace them."""

    _made = {}

    def __getattr__(self, name):
        if name not in self._made:
            region = os.environ.get('AWS_REGION', 'eu-west-2')
            config = Config(signature_version='s3v4', s3={'addressing_style': 'virtual'}) if name == 's3' else None
            self._made[name] = boto3.client(name, region_name=region, config=config)
        return self._made[name]


aws = Clients()
_key = {}


def api_key(s):
    if 'value' not in _key:
        _key['value'] = aws.ssm.get_parameter(Name=s['key_parameter'], WithDecryption=True)['Parameter']['Value']
    return _key['value']


def reply(status, body=None, headers=None):
    return {
        'statusCode': status,
        'headers': {'content-type': 'application/json', 'cache-control': 'no-store', **(headers or {})},
        'body': json.dumps(body if body is not None else {}),
    }


LOOK_OPTIONS = {
    'time': ('morning', 'midday', 'evening', 'overcast', 'night'),
    'lamps': ('off', 'led', 'warm', 'incandescent', 'spots'),
    'camera': ('catalogue', 'studio'),
}
LOOK_DEFAULTS = {'time': 'midday', 'lamps': 'led', 'camera': 'catalogue'}


def valid_look(value):
    look = {**LOOK_DEFAULTS, **(value if isinstance(value, dict) else {})}
    if set(look) != set(LOOK_OPTIONS) or any(look[k] not in LOOK_OPTIONS[k] for k in LOOK_OPTIONS):
        return None
    return look


def valid_request(body):
    try:
        pose = body['pose']
        position, quaternion, fov = pose['position'], pose['quaternion'], pose['fov']
        numbers = [*position, *quaternion, fov]
        ok = (
            SCENE_ID.match(str(body['sceneId']))
            and CUSTOMER.match(str(body['customer']))
            and len(position) == 3
            and len(quaternion) == 4
            and all(isinstance(n, (int, float)) and not isinstance(n, bool) and abs(n) < 1e6 for n in numbers)
            and 5 <= fov <= 120
            and type(body['width']) is int
            and type(body['height']) is int
            and 64 <= body['width'] <= 1920
            and 64 <= body['height'] <= 1080
            and type(body['bytes']) is int
            and body['bytes'] > 0
        )
        look = valid_look(body.get('look'))
    except (KeyError, TypeError):
        return None
    if not (ok and look):
        return None
    return {
        'sceneId': str(body['sceneId']),
        'customer': body['customer'],
        'pose': {'position': list(position), 'quaternion': list(quaternion), 'fov': fov},
        'width': body['width'],
        'height': body['height'],
        'bytes': body['bytes'],
        'look': look,
        'kind': 'walkthrough' if body.get('kind') == 'walkthrough' else 'photo',
    }


def read_json(s, key):
    try:
        return json.loads(aws.s3.get_object(Bucket=s['bucket'], Key=key)['Body'].read())
    except ClientError as error:
        if error.response['Error']['Code'] in ('NoSuchKey', '404'):
            return None
        raise


def write_json(s, key, value):
    aws.s3.put_object(Bucket=s['bucket'], Key=key, Body=json.dumps(value).encode(), ContentType='application/json')


def reserve(s, customer, now, kind=''):
    """Count one job for this customer today, everyone today and everyone this month, all or nothing."""
    limits = ('designs_per_customer', 'designs_daily', 'designs_monthly') if kind else ('per_customer', 'daily_total', 'monthly_total')
    day, month = time.strftime('%Y-%m-%d', time.gmtime(now)), time.strftime('%Y-%m', time.gmtime(now))
    plan = [
        (f'{kind}cust#{day}#{customer}', s[limits[0]], 'daily_limit_for_this_customer', 3 * 86400),
        (f'{kind}day#{day}', s[limits[1]], 'daily_limit_reached', 3 * 86400),
        (f'{kind}month#{month}', s[limits[2]], 'monthly_limit_reached', 70 * 86400),
    ]
    items = [
        {
            'Update': {
                'TableName': s['table'],
                'Key': {'pk': {'S': pk}},
                'UpdateExpression': 'ADD n :one SET expires = :expires',
                'ConditionExpression': 'attribute_not_exists(n) OR n < :max',
                'ExpressionAttributeValues': {
                    ':one': {'N': '1'},
                    ':max': {'N': str(limit)},
                    ':expires': {'N': str(int(now) + ttl)},
                },
            }
        }
        for pk, limit, _, ttl in plan
    ]
    try:
        aws.dynamodb.transact_write_items(TransactItems=items)
        return None
    except ClientError as error:
        if error.response['Error']['Code'] != 'TransactionCanceledException':
            raise
        for reason, (_, _, name, _) in zip(error.response.get('CancellationReasons', []), plan):
            if reason.get('Code') == 'ConditionalCheckFailed':
                return name
        raise


def create_job(s, body, now):
    request = valid_request(body)
    if request is None or request['bytes'] > s['max_upload']:
        return reply(400, {'error': 'bad_request'})
    refused = reserve(s, request['customer'], now)
    if refused:
        return reply(429, {'error': refused})
    job_id = secrets.token_urlsafe(16)
    write_json(s, f'jobs/{job_id}/request.json', request)
    write_json(s, f'jobs/{job_id}/status.json', {'state': 'waiting_for_upload', 'updated': now})
    url = aws.s3.generate_presigned_url(
        'put_object',
        Params={'Bucket': s['bucket'], 'Key': f'jobs/{job_id}/room.glb', 'ContentType': 'model/gltf-binary'},
        ExpiresIn=600,
    )
    return reply(200, {'jobId': job_id, 'uploadUrl': url})


# A walkthrough uses a smaller machine, so three rooms fit in the account's 30 vCPUs at the same time.
WALKTHROUGH_SIZE = {'cpu': '8192', 'memory': '16384'}


def start_task(s, job_id, now, design=None):
    """Start the Fargate task for a queued job or design, once. Returns True if a task is running for it."""
    marker = {'S': f'start#{design or job_id}'}
    try:
        aws.dynamodb.put_item(
            TableName=s['table'],
            Item={'pk': marker, 'expires': {'N': str(int(now) + 86400)}},
            ConditionExpression='attribute_not_exists(pk)',
        )
    except ClientError as error:
        if error.response['Error']['Code'] == 'ConditionalCheckFailedException':
            return True
        raise
    request = {} if design else read_json(s, f'jobs/{job_id}/request.json') or {}
    size = WALKTHROUGH_SIZE if design or request.get('kind') == 'walkthrough' else {}
    try:
        run = aws.ecs.run_task(
            cluster=s['cluster'],
            taskDefinition=s['task'],
            launchType='FARGATE',
            count=1,
            networkConfiguration={
                'awsvpcConfiguration': {
                    'subnets': s['subnets'],
                    'securityGroups': [s['security_group']],
                    'assignPublicIp': 'ENABLED',
                }
            },
            overrides={
                **size,
                'containerOverrides': [
                    {
                        'name': 'render',
                        'environment': [
                            {'name': 'DESIGN', 'value': design} if design else {'name': 'JOB_ID', 'value': job_id},
                            {'name': 'BUCKET', 'value': s['bucket']},
                        ],
                    }
                ]
            },
        )
        started = bool(run.get('tasks')) and not run.get('failures')
    except ClientError:
        started = False
    if not started:
        # Capacity is full for now; a later status check tries again.
        aws.dynamodb.delete_item(TableName=s['table'], Key={'pk': marker})
    return started


def on_upload(s, key, now):
    match = re.fullmatch(r'jobs/([A-Za-z0-9_-]{8,64})/room\.glb', key)
    if not match:
        return
    job_id = match.group(1)
    status = read_json(s, f'jobs/{job_id}/status.json')
    if status is None or status['state'] != 'waiting_for_upload':
        return
    size = aws.s3.head_object(Bucket=s['bucket'], Key=key)['ContentLength']
    if size > s['max_upload']:
        aws.s3.delete_object(Bucket=s['bucket'], Key=key)
        write_json(s, f'jobs/{job_id}/status.json', {'state': 'failed', 'error': 'The room file is too large.', 'updated': now})
        return
    write_json(s, f'jobs/{job_id}/status.json', {'state': 'queued', 'updated': now})
    start_task(s, job_id, now)


def job_status(s, job_id, now):
    status = read_json(s, f'jobs/{job_id}/status.json')
    if status is None:
        return reply(404, {'error': 'not_found'})
    if status['state'] == 'queued':
        start_task(s, job_id, now)
    # Waiting in line is allowed to take longer than drawing: only so many rooms fit at once.
    limit = s['job_seconds'] + 300 if status['state'] == 'rendering' else 3600
    if status['state'] in ('queued', 'rendering') and now - status.get('updated', now) > limit:
        status = {'state': 'failed', 'error': 'The render took too long.', 'updated': now}
        write_json(s, f'jobs/{job_id}/status.json', status)
    body = {'state': status['state']}
    if status.get('error'):
        body['error'] = status['error']
    if status.get('render'):
        body['render'] = status['render']
    if isinstance(status.get('progress'), (int, float)):
        body['progress'] = status['progress']
    return reply(200, body)


def job_image(s, job_id):
    status = read_json(s, f'jobs/{job_id}/status.json')
    if status is None or not status.get('render'):
        return reply(409, {'error': 'not_ready'})
    request = read_json(s, f'jobs/{job_id}/request.json')
    return render_file(s, request['customer'], status['render'], 'page' if '.walkthrough.' in status['render'] else 'picture')


def read_body(event, limit=8192):
    raw = event.get('body') or ''
    if event.get('isBase64Encoded'):
        raw = base64.b64decode(raw).decode()
    if len(raw) > limit:
        return None
    try:
        body = json.loads(raw)
    except ValueError:
        return None
    return body if isinstance(body, dict) else None


def upload_link(s, design, body):
    """Where to send a new design's picture, or, given `from`, a copy of the picture of an earlier design."""
    prefix, source = f'designs/{design}/', body.get('from')
    if source is not None:
        if not JOB_ID.match(str(source)):
            return reply(400, {'error': 'bad_request'})
        try:
            aws.s3.copy_object(
                Bucket=s['bucket'], Key=prefix + 'original',
                CopySource={'Bucket': s['bucket'], 'Key': f"designs/{design.split('/')[0]}/{source}/original"},
            )
        except ClientError as error:
            if error.response['Error']['Code'] in ('NoSuchKey', '404'):
                return reply(404, {'error': 'not_found'})
            raise
        return reply(200, {})
    if body.get('type') not in PICTURE_TYPES or type(body.get('bytes')) is not int or not 0 < body['bytes'] <= s['max_picture']:
        return reply(400, {'error': 'bad_request'})
    url = aws.s3.generate_presigned_url(
        'put_object', Params={'Bucket': s['bucket'], 'Key': prefix + 'original', 'ContentType': body['type']}, ExpiresIn=900,
    )
    return reply(200, {'uploadUrl': url})


def make_design(s, design, spec, now):
    prefix = f'designs/{design}/'
    if read_json(s, prefix + 'status.json') is not None:
        return reply(409, {'error': 'already_made'})
    try:
        size = aws.s3.head_object(Bucket=s['bucket'], Key=prefix + 'original')['ContentLength']
    except ClientError as error:
        if error.response['Error']['Code'] in ('NoSuchKey', '404', '403'):
            return reply(409, {'error': 'no_picture'})
        raise
    if size > s['max_picture']:
        aws.s3.delete_object(Bucket=s['bucket'], Key=prefix + 'original')
        return reply(400, {'error': 'too_large'})
    refused = reserve(s, design.split('/')[0], now, 'design-')
    if refused:
        return reply(429, {'error': refused})
    write_json(s, prefix + 'spec.json', spec)
    write_json(s, prefix + 'status.json', {'state': 'queued', 'updated': now})
    start_task(s, None, now, design)
    return reply(200, {'state': 'queued'})


def design_status(s, design, now):
    status = read_json(s, f'designs/{design}/status.json')
    if status is None:
        return reply(404, {'error': 'not_found'})
    if status['state'] == 'queued':
        start_task(s, None, now, design)
    if status['state'] in ('queued', 'making') and now - status.get('updated', now) > (1500 if status['state'] == 'making' else 3600):
        status = {'state': 'failed', 'error': 'Your designs took too long. Please try again.', 'updated': now}
        write_json(s, f'designs/{design}/status.json', status)
    return reply(200, {k: status[k] for k in ('state', 'error', 'progress', 'result') if k in status})


def design_file(s, design, name):
    if name not in DESIGN_FILES:
        return reply(404, {'error': 'not_found'})
    params = {'Bucket': s['bucket'], 'Key': f'designs/{design}/{name}', 'ResponseContentType': DESIGN_FILES[name]}
    if not name.startswith(('preview-', 'picture')):
        params['ResponseContentDisposition'] = f'attachment; filename="{design.split("/")[1]}-{name}"'
    return {'statusCode': 302, 'headers': {'location': aws.s3.generate_presigned_url('get_object', Params=params, ExpiresIn=300), 'cache-control': 'no-store'}, 'body': ''}


def delete_folder(s, prefix):
    while True:
        found = aws.s3.list_objects_v2(Bucket=s['bucket'], Prefix=prefix).get('Contents', [])
        if not found:
            return reply(200, {'deleted': True})
        for item in found:
            aws.s3.delete_object(Bucket=s['bucket'], Key=item['Key'])


def handle_design(s, method, match, event, now):
    customer, design_id, action, name = match.groups()
    design = f'{customer}/{design_id}'
    if method == 'POST' and action in (None, 'make') and not name:
        body = read_body(event)
        if body is None:
            return reply(400, {'error': 'bad_request'})
        return make_design(s, design, body, now) if action else upload_link(s, design, body)
    if method == 'GET' and action is None:
        return design_status(s, design, now)
    if method == 'GET' and action == 'file' and name:
        return design_file(s, design, name)
    if method == 'DELETE' and action is None:
        return delete_folder(s, f'designs/{design}/')
    return reply(404, {'error': 'not_found'})


def list_renders(s, customer):
    """Everything this customer has made, newest first, read from the folder names alone."""
    prefix, found, more = f'renders/{customer}/', {}, {}
    while True:
        page = aws.s3.list_objects_v2(Bucket=s['bucket'], Prefix=prefix, **more)
        for item in page.get('Contents', []):
            name, _, file = item['Key'][len(prefix):].partition('/')
            match = RENDER_NAME.fullmatch(name)
            if match:
                made, kind, scene, _ = match.groups()
                found.setdefault(name, {'id': name, 'made': int(made), 'kind': kind, 'sceneId': scene, 'thumb': False})
                found[name]['thumb'] |= file == 'thumb.jpg'
        if not page.get('NextContinuationToken'):
            return reply(200, {'renders': sorted(found.values(), key=lambda r: -r['made'])})
        more = {'ContinuationToken': page['NextContinuationToken']}


def render_file(s, customer, name, which, save_as=None):
    file, kind = RENDER_FILES[which]
    params = {'Bucket': s['bucket'], 'Key': f'renders/{customer}/{name}/{file}', 'ResponseContentType': kind}
    if save_as:
        safe = re.sub(r'[^A-Za-z0-9 _-]', '', save_as).strip()[:60] or 'My room'
        params['ResponseContentDisposition'] = f'attachment; filename="{safe}{os.path.splitext(file)[1]}"'
    url = aws.s3.generate_presigned_url('get_object', Params=params, ExpiresIn=300)
    return {'statusCode': 302, 'headers': {'location': url, 'cache-control': 'no-store'}, 'body': ''}


def save_thumb(s, customer, name, body):
    try:
        picture = base64.b64decode((body or {}).get('jpeg') or '', validate=True)
    except (ValueError, TypeError):
        picture = b''
    folder = f'renders/{customer}/{name}/'
    if not picture.startswith(b'\xff\xd8\xff') or not aws.s3.list_objects_v2(Bucket=s['bucket'], Prefix=folder).get('Contents'):
        return reply(400, {'error': 'bad_request'})
    aws.s3.put_object(Bucket=s['bucket'], Key=folder + 'thumb.jpg', Body=picture, ContentType='image/jpeg')
    return reply(200, {})


def handle_render(s, method, match, event):
    customer, name, which = match.groups()
    if name is None:
        return list_renders(s, customer) if method == 'GET' else reply(404, {'error': 'not_found'})
    if not RENDER_NAME.fullmatch(name):
        return reply(404, {'error': 'not_found'})
    if method == 'GET' and which in RENDER_FILES:
        return render_file(s, customer, name, which, (event.get('queryStringParameters') or {}).get('save_as'))
    if method == 'POST' and which == 'thumb':
        return save_thumb(s, customer, name, read_body(event, MAX_THUMB * 4 // 3 + 100))
    if method == 'DELETE' and which is None:
        return delete_folder(s, f'renders/{customer}/{name}/')
    return reply(404, {'error': 'not_found'})


def owned_by(s, job_id, customer):
    request = read_json(s, f'jobs/{job_id}/request.json')
    return request is not None and request.get('customer') == customer


def handle_http(s, event, now):
    http = event['requestContext']['http']
    method, path = http['method'], event.get('rawPath', '')
    if method == 'GET' and path == '/health':
        return reply(200, {'ok': True})
    given = (event.get('headers') or {}).get('authorization', '')
    if not hmac.compare_digest(given, f'Bearer {api_key(s)}'):
        return reply(401, {'error': 'unauthorized'})
    if method == 'POST' and path == '/jobs':
        body = read_body(event)
        return reply(400, {'error': 'bad_request'}) if body is None else create_job(s, body, now)
    design = DESIGN_PATH.fullmatch(path)
    if design:
        return handle_design(s, method, design, event, now)
    render = RENDER_PATH.fullmatch(path)
    if render:
        return handle_render(s, method, render, event)
    match = re.fullmatch(r'/jobs/([A-Za-z0-9_-]{8,64})(/image)?', path)
    if method == 'GET' and match:
        # The studio says who is asking; a finished room opens only for the customer who made it.
        customer = (event.get('queryStringParameters') or {}).get('customer')
        if customer is not None and not owned_by(s, match.group(1), customer):
            return reply(404, {'error': 'not_found'})
        return job_image(s, match.group(1)) if match.group(2) else job_status(s, match.group(1), now)
    return reply(404, {'error': 'not_found'})


def handler(event, _context=None, now=None):
    s = settings()
    now = time.time() if now is None else now
    if 'Records' in event:
        for record in event['Records']:
            on_upload(s, record['s3']['object']['key'].replace('+', ' '), now)
        return None
    return handle_http(s, event, now)
