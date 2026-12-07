FROM python:3.10-slim-bookworm

WORKDIR /app
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OPENBLAS_NUM_THREADS=1
COPY requirements.txt ./
# docopt публикуется как sdist, поэтому инструменты сборки также закреплены.
RUN pip install --no-cache-dir setuptools==80.9.0 wheel==0.45.1 \
 && pip install --no-cache-dir --no-deps --no-build-isolation -r requirements.txt \
 && pip check
COPY service.py ./
USER 10001:10001
CMD ["python", "service.py"]
