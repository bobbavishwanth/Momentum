FROM python:3.14-slim
WORKDIR /app
COPY requirements*.txt ./
RUN pip install --no-cache-dir -r requirements-postgres.txt
COPY app ./app
COPY migrations ./migrations
RUN useradd --create-home momentum && mkdir -p /app/data && chown momentum /app/data
USER momentum
EXPOSE 8000
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000"]
