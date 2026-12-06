FROM python:3.11-slim
ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY app ./app
COPY static ./static
# Hosts such as Hugging Face run the container as a non-root user, so the data folder must be writable.
RUN mkdir -p data/sites && chmod -R 777 data
# 7860 is the Hugging Face default; Render and Cloud Run pass their own PORT.
ENV PORT=7860
EXPOSE 7860
# Proxy headers let the app see https behind the host's proxy, so QR links use https.
CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT} --proxy-headers --forwarded-allow-ips='*'"]
