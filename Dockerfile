FROM python:3.12-slim-bookworm AS api
ENV PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 OMP_NUM_THREADS=1 OPENBLAS_NUM_THREADS=1 HOME=/tmp
WORKDIR /app
COPY deploy/requirements-linux.txt /tmp/requirements.txt
# The pinned Linux x86-64 scikit-learn and XGBoost CPU wheels bundle OpenMP.
RUN python -m pip install --no-cache-dir --only-binary=:all: --retries 5 --timeout 60 -r /tmp/requirements.txt
RUN python -m pip check \
    && python -c 'import xgboost, sklearn, pandas, psycopg; from sklearn.ensemble import RandomForestRegressor; xgboost.XGBRegressor(n_estimators=1, n_jobs=1).fit([[0.0],[1.0]], [0.0,1.0]); RandomForestRegressor(n_estimators=1, n_jobs=1).fit([[0.0],[1.0]], [0.0,1.0])' \
    && mkdir -p /app/backend/web/assets /app/.oceanlens-ml /run/oceanlens
COPY backend/*.py backend/index.html backend/schema.sql ./backend/
COPY backend/data/*.json ./backend/data/
COPY THIRD-PARTY.txt ./
USER 10001:10001
EXPOSE 8000
CMD ["python","-m","uvicorn","backend.main:app","--host","0.0.0.0","--port","8000","--workers","1","--no-access-log","--no-proxy-headers","--no-server-header"]

FROM nginx:stable AS web
COPY deploy/nginx.conf /etc/nginx/nginx.conf
# Phase 10 ships compiled assets. CI also refreshes them before building images.
COPY backend/web/index.html /srv/oceanlens/index.html
COPY backend/web/assets/ /srv/oceanlens/assets/
COPY THIRD-PARTY.txt /srv/oceanlens/
USER 101:101
EXPOSE 8080
ENTRYPOINT ["nginx","-e","stderr"]
CMD ["-g","daemon off;"]
