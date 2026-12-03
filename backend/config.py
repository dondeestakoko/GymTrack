import os
from pathlib import Path
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"

if ENV_PATH.exists():
    load_dotenv(ENV_PATH)
else:
    load_dotenv()

GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "qwen/qwen3.8-27b").strip()
PORT = int(os.getenv("PORT", "8000"))
HOST = os.getenv("HOST", "0.0.0.0")

# Persistent PostgreSQL URL (Vercel Neon / Vercel Postgres / Supabase / Railway)
DATABASE_URL = (
    os.getenv("DATABASE_URL")
    or os.getenv("POSTGRES_URL")
    or os.getenv("POSTGRES_PRISMA_URL")
    or os.getenv("POSTGRES_URL_NON_POOLING")
    or ""
).strip()

IS_VERCEL = bool(os.getenv("VERCEL"))

if DATABASE_URL:
    STORAGE_MODE = "postgres"
    DB_PATH = Path("/tmp/gymtrack.db") if IS_VERCEL else BASE_DIR / "gymtrack.db"
elif IS_VERCEL:
    STORAGE_MODE = "ephemeral"
    DB_PATH = Path("/tmp/gymtrack.db")
else:
    STORAGE_MODE = "sqlite_local"
    DB_PATH = BASE_DIR / "gymtrack.db"

FRONTEND_DIR = BASE_DIR / "frontend"
