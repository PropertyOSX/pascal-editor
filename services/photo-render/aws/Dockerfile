# The render job for AWS Fargate (built by AWS CodeBuild; build context is this folder plus ../render.py).
FROM python:3.13-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
      libgomp1 libxi6 libxfixes3 libxrender1 libxxf86vm1 libxkbcommon0 libsm6 libgl1 libegl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY render.py walkthrough.py maker.py worker.py ./
COPY models/upscale-x4.onnx models/LICENSE.real-esrgan models/
COPY viewer/shell.html viewer/viewer.js viewer/

RUN useradd --system --create-home render
USER render
CMD ["python", "worker.py"]
