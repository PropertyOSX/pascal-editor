# Photo Curtain render service. Not built or run yet: no Docker in the workspace where this was written.
FROM python:3.13-slim-bookworm

RUN apt-get update && apt-get install -y --no-install-recommends \
      libgomp1 libxi6 libxfixes3 libxrender1 libxxf86vm1 libxkbcommon0 libsm6 libgl1 libegl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY render.py server.py ./

RUN useradd --system --create-home render && mkdir -p /var/photo-render && chown render /var/photo-render
USER render
ENV PHOTO_RENDER_DATA=/var/photo-render PORT=8080
EXPOSE 8080
CMD ["python", "server.py"]
