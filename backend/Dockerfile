FROM python:3.12-slim

WORKDIR /app

# Build arguments for immutable release identification
ARG GIT_SHA=unknown
ARG BUILD_TIME=unknown
ARG VERSION=3.0.0

ENV GIT_SHA=$GIT_SHA
ENV BUILD_TIME=$BUILD_TIME
ENV VERSION=$VERSION
ENV PYTHONUNBUFFERED=1

# Install dependencies
COPY requirements.lock.txt .
RUN pip install --no-cache-dir -r requirements.lock.txt

# Create non-root system user
RUN groupadd -r appgroup && useradd -r -g appgroup -d /app -s /sbin/nologin appuser

# Copy source and set ownership
COPY . .
RUN chmod +x docker-entrypoint.sh && chown -R appuser:appgroup /app

USER appuser

EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=8s --start-period=30s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health/live', timeout=5)"

ENTRYPOINT ["./docker-entrypoint.sh"]
