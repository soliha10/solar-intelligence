FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 \
    YOLO_OFFLINE=1 NO_ALBUMENTATIONS_UPDATE=1 YOLO_CONFIG_DIR=/tmp/ultralytics \
    AI_MODELS_DIR=/app/models AI_DEVICE=cpu

RUN apt-get update \
    && apt-get install -y --no-install-recommends libglib2.0-0 libgl1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt requirements-dev.txt ./
# CPU-only PyTorch wheels keep the image small; other packages from PyPI.
RUN pip install torch==2.14.1 torchvision==0.29.1 --index-url https://download.pytorch.org/whl/cpu \
    && pip install -r requirements-dev.txt

COPY . .
RUN useradd --create-home --uid 1000 appuser && chown -R appuser /app
USER appuser

EXPOSE 8100
# Model weights are mounted read-only at /app/models (see docker-compose.yml).
CMD ["uvicorn", "inference.app:app", "--host", "0.0.0.0", "--port", "8100"]
