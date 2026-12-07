FROM python:3.12-slim
WORKDIR /srv/geometry
COPY requirements.txt requirements-ifc.txt ./
ARG ENABLE_IFC=false
RUN pip install --no-cache-dir -r requirements.txt \
    && if [ "$ENABLE_IFC" = "true" ]; then pip install --no-cache-dir -r requirements-ifc.txt; fi \
    && useradd --uid 10001 --create-home worker
COPY extract.py server.py linework.py pdf_paths.py pdf_dossier.py pdf_supplier.py ifc_evidence.py ./
USER worker
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 OPENBLAS_NUM_THREADS=1 OMP_NUM_THREADS=1 PORT=8080
EXPOSE 8080
CMD ["sh", "-c", "uvicorn server:app --host 0.0.0.0 --port ${PORT:-8080} --log-level warning"]
