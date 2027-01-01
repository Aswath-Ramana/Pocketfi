# Local Backend & Database Setup

This folder mirrors the FastAPI backend (`backend/`) and canonical PostgreSQL 16 schema (`db/`) from the main PocketFi repository.

## 1. Create a Python virtualenv & install dependencies
```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 2. Configure environment
```bash
cp backend/.env.example backend/.env
```
Update `DATABASE_URL` and `SECRET_KEY` in `backend/.env`. Keep `AA_ENABLED=false` (Account Aggregator stays off).

## 3. Create the PostgreSQL 16 database & run migrations
```bash
createdb pocketfi_studio
cd backend
source .venv/bin/activate
python3 -m alembic upgrade head
cd ..
python3 db/validate_schema.py --base-url "postgresql://postgres:postgres@localhost:5432/pocketfi_studio"
```

## 4. Start Backend & Frontend
- **Backend** (matches Vite `/api` proxy on `127.0.0.1:8000`):
  ```bash
  cd backend && source .venv/bin/activate && python3 -m uvicorn main:app --reload --port 8000
  ```
- **Frontend** (serves on `http://127.0.0.1:3001`):
  ```bash
  npm run dev -- --port 3001 --host 127.0.0.1
  ```

## 5. Run Tests
```bash
cd backend && DATABASE_URL=postgresql://postgres:postgres@localhost:5432/pocketfi_studio ENVIRONMENT=test REDIS_ENABLED=false python3 -m pytest tests/ -q
```
