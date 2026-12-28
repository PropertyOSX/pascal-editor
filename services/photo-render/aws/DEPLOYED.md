# Photo Curtain on AWS: what exists (account 373013012950, eu-west-2)

No secrets here. Created 2026-12-20 for the customer; nothing runs between pictures.

| Resource | Name | Notes |
|---|---|---|
| Storage bucket | `propertyos-photo-render-373013012950` | Private. `jobs/` deleted after 1 day, `build/` after 7. Browser upload allowed from `https://studio.decoratus.co.uk` (PUT only). |
| Counters table | `propertyos-photo-render` (DynamoDB, pay per request) | Daily per customer, daily total, monthly total; expires automatically. |
| Controller | Lambda `propertyos-photo-render-controller` (Python 3.13, 256 MB) | Function URL `https://bfe7uuqm2aow54ksb6tslmh5na0gshpb.lambda-url.eu-west-2.on.aws` (set as the studio's `PHOTO_RENDER_URL`, no trailing slash). Bearer key checked in the function. S3 upload of `jobs/*/room.glb` triggers it. |
| Shared key | SSM SecureString `/propertyos/photo-render/key` | Same value must be the studio's `PHOTO_RENDER_KEY`. Never print it. |
| Render job | ECS cluster `propertyos-photo-render`, task definition `propertyos-photo-render`, Fargate x86, 16 vCPU / 32 GB | One task per picture, public IP, security group `sg-03a4599cf850eb1de` (no inbound), default VPC subnets. |
| Container image | ECR `propertyos-photo-render:latest` (613 MB, keeps 2 images; `previous` marks the one before, to go back to) | Built by CodeBuild project `propertyos-photo-render-build` from `build/src/` in the bucket, or from a GitHub commit with a buildspec override (used 2026-12-27). |
| Roles | `propertyos-photo-render-{controller,task,task-exec,codebuild}` | Minimal permissions for each job. |
| Logs | `/propertyos/photo-render/worker`, `/aws/lambda/propertyos-photo-render-controller`, `/aws/codebuild/propertyos-photo-render-build` | 7 days. |

3D walkthroughs use the same service: a job with `kind: walkthrough` runs `walkthrough.py` on 8 vCPU / 16 GB
(three at once fit in the account's 30 vCPUs) and writes `page.html`, which the studio opens in a frame.
They share the photo limits below. Finished rooms and pictures are kept in `renders/<customer>/<time>.<kind>.<room>.<job>/`
until the customer deletes them; only the working files in `jobs/` are deleted after 1 day. Inline policy `renders` on the
task and controller roles gives access to that prefix.

Customers' wall designs (Make your own) use the same service and bucket: `designs/<customer>/<design>/` holds the
original picture, `spec.json`, `status.json`, previews and the files to print from. No expiry rule covers `designs/`;
only the customer deleting a design removes them. `maker.py` runs on 8 vCPU / 16 GB. Inline policy `designs` on the
task and controller roles gives access to that prefix. Separate limits: 10 designs per customer per day, 100 per day,
1,000 per month (`DESIGNS_PER_CUSTOMER`, `DESIGNS_DAILY`, `DESIGNS_MONTHLY`; defaults in `controller.py`).

Limits (Lambda environment): 5 renders per customer per day, 100 per day overall, 1,000 per month overall.
Change them with `aws lambda update-function-configuration` (`DAILY_PER_CUSTOMER`, `DAILY_TOTAL`, `MONTHLY_TOTAL`).

Rebuild the image or controller: upload the files in `services/photo-render` (`render.py`) and `services/photo-render/aws`
(`controller.py`, `worker.py`, `Dockerfile`, `requirements.txt`) to `build/src/` in the bucket as plain text, then start the
CodeBuild project; it pushes the image and writes `build/controller.zip`, which `update-function-code` takes.
(The AWS connector used here corrupts binary uploads; text uploads are safe.)
