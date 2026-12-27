"""Photo Curtain on AWS: the controller (one Lambda behind a function URL, plus an S3 trigger).

Jobs live in S3 under jobs/<id>/ (request.json, status.json, room.glb, picture.png); the counters
live in DynamoDB. Each render runs as its own Fargate task (worker.py), so nothing runs, or is
billed, between pictures. Contract: apps/editor/PHOTO_RENDER.md.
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


def reserve(s, customer, now):
    """Count one render for this customer today, everyone today and everyone this month, all or nothing."""
    day, month = time.strftime('%Y-%m-%d', time.gmtime(now)), time.strftime('%Y-%m', time.gmtime(now))
    plan = [
        (f'cust#{day}#{customer}', s['per_customer'], 'daily_limit_for_this_customer', 3 * 86400),
        (f'day#{day}', s['daily_total'], 'daily_limit_reached', 3 * 86400),
        (f'month#{month}', s['monthly_total'], 'monthly_limit_reached', 70 * 86400),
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


def start_task(s, job_id, now):
    """Start the Fargate task for a queued job, once. Returns True if a task is running for it."""
    marker = {'S': f'start#{job_id}'}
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
    request = read_json(s, f'jobs/{job_id}/request.json') or {}
    size = WALKTHROUGH_SIZE if request.get('kind') == 'walkthrough' else {}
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
                            {'name': 'JOB_ID', 'value': job_id},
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
    if isinstance(status.get('progress'), (int, float)):
        body['progress'] = status['progress']
    return reply(200, body)


def job_image(s, job_id):
    status = read_json(s, f'jobs/{job_id}/status.json')
    if status is None or status['state'] != 'done':
        return reply(409, {'error': 'not_ready'})
    page = status.get('file') == 'walkthrough.html'
    url = aws.s3.generate_presigned_url(
        'get_object',
        Params={
            'Bucket': s['bucket'],
            'Key': f'jobs/{job_id}/' + ('walkthrough.html' if page else 'picture.png'),
            'ResponseContentType': 'text/html; charset=utf-8' if page else 'image/png',
        },
        ExpiresIn=300,
    )
    return {'statusCode': 302, 'headers': {'location': url, 'cache-control': 'no-store'}, 'body': ''}


def handle_http(s, event, now):
    http = event['requestContext']['http']
    method, path = http['method'], event.get('rawPath', '')
    if method == 'GET' and path == '/health':
        return reply(200, {'ok': True})
    given = (event.get('headers') or {}).get('authorization', '')
    if not hmac.compare_digest(given, f'Bearer {api_key(s)}'):
        return reply(401, {'error': 'unauthorized'})
    if method == 'POST' and path == '/jobs':
        raw = event.get('body') or ''
        if event.get('isBase64Encoded'):
            raw = base64.b64decode(raw).decode()
        if len(raw) > 8192:
            return reply(400, {'error': 'bad_request'})
        try:
            body = json.loads(raw)
        except ValueError:
            return reply(400, {'error': 'bad_request'})
        return create_job(s, body, now)
    match = re.fullmatch(r'/jobs/([A-Za-z0-9_-]{8,64})(/image)?', path)
    if method == 'GET' and match:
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
