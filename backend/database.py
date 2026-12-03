import sqlite3
import ssl
import json
import uuid
import hashlib
import secrets
from urllib.parse import urlparse, parse_qs, unquote
from datetime import datetime
from typing import List, Dict, Any, Optional, Tuple
from backend import config

try:
    import pg8000.dbapi as pg8000_dbapi
except ImportError:
    pg8000_dbapi = None

_ACTIVE_STORAGE_MODE = config.STORAGE_MODE


class _DBWrapper:
    """Thin DB-API wrapper unifying SQLite (?) and PostgreSQL (%s) queries."""

    def __init__(self, conn, is_postgres: bool):
        self.conn = conn
        self.is_postgres = is_postgres
        self.cursor = conn.cursor()

    def _adapt_sql(self, sql: str) -> str:
        if self.is_postgres:
            return sql.replace("?", "%s")
        return sql

    def execute(self, sql: str, params: Tuple = ()):
        adapted = self._adapt_sql(sql)
        self.cursor.execute(adapted, params)
        return self.cursor

    def fetchone_dict(self) -> Optional[Dict[str, Any]]:
        row = self.cursor.fetchone()
        if row is None:
            return None
        if self.is_postgres:
            cols = [desc[0] for desc in self.cursor.description]
            return dict(zip(cols, row))
        return dict(row)

    def fetchall_dict(self) -> List[Dict[str, Any]]:
        rows = self.cursor.fetchall()
        if not rows:
            return []
        if self.is_postgres:
            cols = [desc[0] for desc in self.cursor.description]
            return [dict(zip(cols, r)) for r in rows]
        return [dict(r) for r in rows]

    def commit(self):
        self.conn.commit()

    def close(self):
        try:
            self.cursor.close()
        except Exception:
            pass
        try:
            self.conn.close()
        except Exception:
            pass


def _connect_postgres(database_url: str):
    parsed = urlparse(database_url)
    qs = parse_qs(parsed.query)
    sslmode = (qs.get("sslmode", ["require"])[0] or "require").lower()

    ssl_context = None
    if sslmode != "disable":
        ssl_context = ssl.create_default_context()
        ssl_context.check_hostname = False
        ssl_context.verify_mode = ssl.CERT_NONE

    return pg8000_dbapi.connect(
        user=unquote(parsed.username or ""),
        password=unquote(parsed.password or ""),
        host=parsed.hostname or "localhost",
        port=parsed.port or 5432,
        database=(parsed.path or "").lstrip("/") or "postgres",
        ssl_context=ssl_context,
        timeout=10,
    )


def get_db() -> _DBWrapper:
    global _ACTIVE_STORAGE_MODE
    if config.DATABASE_URL and pg8000_dbapi is not None:
        try:
            conn = _connect_postgres(config.DATABASE_URL)
            _ACTIVE_STORAGE_MODE = "postgres"
            return _DBWrapper(conn, is_postgres=True)
        except Exception as e:
            print(f"[Database] PostgreSQL connection failed, falling back to SQLite: {e}")

    _ACTIVE_STORAGE_MODE = "ephemeral" if config.IS_VERCEL else "sqlite_local"
    conn = sqlite3.connect(config.DB_PATH, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    return _DBWrapper(conn, is_postgres=False)


def get_storage_mode() -> str:
    return _ACTIVE_STORAGE_MODE


EMPTY_ROUTINE = {
    "lundi": {"title": "Lundi", "is_rest": False, "notes": "", "exercises": []},
    "mardi": {"title": "Mardi", "is_rest": False, "notes": "", "exercises": []},
    "mercredi": {"title": "Mercredi", "is_rest": False, "notes": "", "exercises": []},
    "jeudi": {"title": "Jeudi", "is_rest": False, "notes": "", "exercises": []},
    "vendredi": {"title": "Vendredi", "is_rest": False, "notes": "", "exercises": []},
    "samedi": {"title": "Samedi", "is_rest": False, "notes": "", "exercises": []},
    "dimanche": {"title": "Dimanche", "is_rest": False, "notes": "", "exercises": []},
}


def make_empty_routine() -> Dict[str, Any]:
    return json.loads(json.dumps(EMPTY_ROUTINE))


DEFAULT_ROUTINE = {
    "lundi": {
        "title": "Lundi — Repos + Jeûne",
        "is_rest": True,
        "notes": "Pas de musculation. Récupération & hydratation.",
        "exercises": []
    },
    "mardi": {
        "title": "Mardi — Pectoraux + Épaules + Triceps",
        "is_rest": False,
        "notes": "12h — Musculation (30g whey + 5g créatine après séance)",
        "exercises": [
            {"id": "mar_1", "name": "Développé couché", "sets": 4, "reps": "6-8", "weight": 70.0, "initial_weight": 70.0},
            {"id": "mar_2", "name": "Développé incliné haltères", "sets": 3, "reps": "8-10", "weight": 24.0, "initial_weight": 24.0},
            {"id": "mar_3", "name": "Écartés poulie", "sets": 3, "reps": "10-15", "weight": 12.0, "initial_weight": 12.0},
            {"id": "mar_4", "name": "Développé épaules", "sets": 3, "reps": "8-10", "weight": 20.0, "initial_weight": 20.0},
            {"id": "mar_5", "name": "Élévations latérales", "sets": 4, "reps": "12-15", "weight": 10.0, "initial_weight": 10.0},
            {"id": "mar_6", "name": "Triceps poulie", "sets": 3, "reps": "10-12", "weight": 25.0, "initial_weight": 25.0},
            {"id": "mar_7", "name": "Extension triceps au-dessus de la tête", "sets": 3, "reps": "12-15", "weight": 20.0, "initial_weight": 20.0},
            {"id": "mar_8", "name": "Triceps corde", "sets": 3, "reps": "12-15", "weight": 20.0, "initial_weight": 20.0},
            {"id": "mar_9", "name": "Pompes serrées", "sets": 3, "reps": "Échec", "weight": 0.0, "initial_weight": 0.0}
        ]
    },
    "mercredi": {
        "title": "Mercredi — Dos + Biceps",
        "is_rest": False,
        "notes": "12h — Musculation (Priorité à la qualité de contraction)",
        "exercises": [
            {"id": "mer_1", "name": "Tractions / tirage vertical", "sets": 4, "reps": "6-10", "weight": 60.0, "initial_weight": 60.0},
            {"id": "mer_2", "name": "Rowing barre", "sets": 4, "reps": "8-10", "weight": 60.0, "initial_weight": 60.0},
            {"id": "mer_3", "name": "Tirage horizontal", "sets": 3, "reps": "8-12", "weight": 55.0, "initial_weight": 55.0},
            {"id": "mer_4", "name": "Tirage vertical prise neutre", "sets": 3, "reps": "10-12", "weight": 50.0, "initial_weight": 50.0},
            {"id": "mer_5", "name": "Face pull", "sets": 3, "reps": "12-15", "weight": 20.0, "initial_weight": 20.0},
            {"id": "mer_6", "name": "Curl barre", "sets": 3, "reps": "8-10", "weight": 25.0, "initial_weight": 25.0},
            {"id": "mer_7", "name": "Curl incliné haltères", "sets": 3, "reps": "10-12", "weight": 12.0, "initial_weight": 12.0},
            {"id": "mer_8", "name": "Curl marteau", "sets": 3, "reps": "10-12", "weight": 14.0, "initial_weight": 14.0},
            {"id": "mer_9", "name": "Curl poulie", "sets": 3, "reps": "12-15", "weight": 15.0, "initial_weight": 15.0}
        ]
    },
    "jeudi": {
        "title": "Jeudi — Repos + Jeûne",
        "is_rest": True,
        "notes": "Récupération complète. Pas de musculation. 5g créatine au repas.",
        "exercises": []
    },
    "vendredi": {
        "title": "Vendredi — Jambes",
        "is_rest": False,
        "notes": "12h — Musculation (Bas du corps)",
        "exercises": [
            {"id": "ven_1", "name": "Squat", "sets": 4, "reps": "6-8", "weight": 80.0, "initial_weight": 80.0},
            {"id": "ven_2", "name": "Presse à cuisses", "sets": 3, "reps": "8-12", "weight": 140.0, "initial_weight": 140.0},
            {"id": "ven_3", "name": "Soulevé de terre roumain", "sets": 3, "reps": "8-10", "weight": 70.0, "initial_weight": 70.0},
            {"id": "ven_4", "name": "Leg curl", "sets": 3, "reps": "10-12", "weight": 40.0, "initial_weight": 40.0},
            {"id": "ven_5", "name": "Leg extension", "sets": 3, "reps": "12-15", "weight": 45.0, "initial_weight": 45.0},
            {"id": "ven_6", "name": "Mollets", "sets": 4, "reps": "12-15", "weight": 50.0, "initial_weight": 50.0}
        ]
    },
    "samedi": {
        "title": "Samedi — Upper + Spécial Bras",
        "is_rest": False,
        "notes": "12h — Grosse séance bras de la semaine",
        "exercises": [
            {"id": "sam_1", "name": "Développé incliné machine", "sets": 3, "reps": "8-12", "weight": 50.0, "initial_weight": 50.0},
            {"id": "sam_2", "name": "Tirage horizontal", "sets": 3, "reps": "8-12", "weight": 55.0, "initial_weight": 55.0},
            {"id": "sam_3", "name": "Développé épaules", "sets": 3, "reps": "8-12", "weight": 22.0, "initial_weight": 22.0},
            {"id": "sam_4", "name": "Tirage vertical", "sets": 3, "reps": "8-12", "weight": 55.0, "initial_weight": 55.0},
            {"id": "sam_5", "name": "Élévations latérales", "sets": 3, "reps": "12-15", "weight": 10.0, "initial_weight": 10.0},
            {"id": "sam_6", "name": "Curl biceps", "sets": 4, "reps": "10-12", "weight": 14.0, "initial_weight": 14.0},
            {"id": "sam_7", "name": "Triceps poulie", "sets": 4, "reps": "10-12", "weight": 25.0, "initial_weight": 25.0},
            {"id": "sam_8", "name": "Curl marteau", "sets": 3, "reps": "10-12", "weight": 14.0, "initial_weight": 14.0},
            {"id": "sam_9", "name": "Extension triceps au-dessus de la tête", "sets": 3, "reps": "12-15", "weight": 20.0, "initial_weight": 20.0}
        ]
    },
    "dimanche": {
        "title": "Dimanche — Jambes + Abdos",
        "is_rest": False,
        "notes": "12h — Musculation (Fin de cycle)",
        "exercises": [
            {"id": "dim_1", "name": "Hack squat / presse", "sets": 4, "reps": "8-10", "weight": 100.0, "initial_weight": 100.0},
            {"id": "dim_2", "name": "Fentes bulgares", "sets": 3, "reps": "8-10", "weight": 14.0, "initial_weight": 14.0},
            {"id": "dim_3", "name": "Leg curl", "sets": 3, "reps": "10-12", "weight": 40.0, "initial_weight": 40.0},
            {"id": "dim_4", "name": "Hip thrust", "sets": 3, "reps": "8-12", "weight": 80.0, "initial_weight": 80.0},
            {"id": "dim_5", "name": "Leg extension", "sets": 3, "reps": "12-15", "weight": 45.0, "initial_weight": 45.0},
            {"id": "dim_6", "name": "Mollets", "sets": 4, "reps": "12-15", "weight": 50.0, "initial_weight": 50.0},
            {"id": "dim_7", "name": "Crunch poulie", "sets": 3, "reps": "12-15", "weight": 30.0, "initial_weight": 30.0},
            {"id": "dim_8", "name": "Relevés de jambes", "sets": 3, "reps": "10-15", "weight": 0.0, "initial_weight": 0.0}
        ]
    }
}

# --- Password & Security Helpers ---

def hash_password(password: str, salt: Optional[str] = None) -> tuple:
    if not salt:
        salt = secrets.token_hex(16)
    derived = hashlib.sha256((salt + password).encode('utf-8')).hexdigest()
    return derived, salt


def verify_password(password: str, password_hash: str, salt: str) -> bool:
    derived, _ = hash_password(password, salt)
    return secrets.compare_digest(derived, password_hash)


# --- DB Initialization ---

def init_db():
    db = get_db()
    try:
        db.execute("""
        CREATE TABLE IF NOT EXISTS user_settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );
        """)

        db.execute("""
        CREATE TABLE IF NOT EXISTS weight_history (
            id TEXT PRIMARY KEY,
            exercise_name TEXT NOT NULL,
            day_key TEXT NOT NULL,
            weight DOUBLE PRECISION NOT NULL,
            recorded_at TEXT NOT NULL,
            user_email TEXT DEFAULT ''
        );
        """)

        db.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id TEXT PRIMARY KEY,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT,
            salt TEXT,
            google_id TEXT,
            created_at TEXT NOT NULL
        );
        """)

        db.execute("""
        CREATE TABLE IF NOT EXISTS sessions (
            token TEXT PRIMARY KEY,
            user_id TEXT NOT NULL,
            email TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """)

        # SQLite soft migration for older DBs missing user_email
        if not db.is_postgres:
            db.execute("PRAGMA table_info(weight_history)")
            cols = [col["name"] for col in db.fetchall_dict()]
            if "user_email" not in cols:
                db.execute("ALTER TABLE weight_history ADD COLUMN user_email TEXT DEFAULT ''")

        db.execute("""
        CREATE TABLE IF NOT EXISTS shared_routines (
            id TEXT PRIMARY KEY,
            title TEXT NOT NULL,
            routine_json TEXT NOT NULL,
            created_at TEXT NOT NULL
        );
        """)

        db.commit()

        # Seed default routine if missing
        db.execute("SELECT value FROM user_settings WHERE key = ?", ("user_routine",))
        row = db.fetchone_dict()
        if not row:
            db.execute(
                "INSERT INTO user_settings (key, value) VALUES (?, ?)",
                ("user_routine", json.dumps(DEFAULT_ROUTINE)),
            )
            db.commit()
    finally:
        db.close()


# --- User & Session Operations ---

def create_user(email: str, password: Optional[str] = None, google_id: Optional[str] = None) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    db = get_db()
    try:
        db.execute("SELECT id FROM users WHERE email = ?", (clean_email,))
        if db.fetchone_dict():
            raise ValueError("Un compte existe déjà avec cette adresse.")

        user_id = str(uuid.uuid4())
        pw_hash, salt = (None, None)
        if password:
            pw_hash, salt = hash_password(password)

        db.execute(
            """
            INSERT INTO users (id, email, password_hash, salt, google_id, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (user_id, clean_email, pw_hash, salt, google_id, datetime.now().isoformat()),
        )
        db.commit()
    finally:
        db.close()

    get_routine(clean_email)
    return {"id": user_id, "email": clean_email}


def authenticate_user(email: str, password: str) -> Optional[Dict[str, Any]]:
    clean_email = email.strip().lower()
    db = get_db()
    try:
        db.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
        user = db.fetchone_dict()
    finally:
        db.close()

    if not user or not user.get("password_hash") or not user.get("salt"):
        return None

    if verify_password(password, user["password_hash"], user["salt"]):
        return user
    return None


def get_or_create_google_user(email: str, google_id: str) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    db = get_db()
    try:
        db.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
        user = db.fetchone_dict()

        if not user:
            user_id = str(uuid.uuid4())
            db.execute(
                """
                INSERT INTO users (id, email, google_id, created_at)
                VALUES (?, ?, ?, ?)
                """,
                (user_id, clean_email, google_id, datetime.now().isoformat()),
            )
            db.commit()
            user_data = {"id": user_id, "email": clean_email, "google_id": google_id}
        else:
            user_data = user
            if not user.get("google_id"):
                db.execute("UPDATE users SET google_id = ? WHERE email = ?", (google_id, clean_email))
                db.commit()
    finally:
        db.close()

    get_routine(clean_email)
    return user_data


def create_session(user_id: str, email: str) -> str:
    token = secrets.token_hex(32)
    db = get_db()
    try:
        db.execute(
            """
            INSERT INTO sessions (token, user_id, email, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (token, user_id, email.strip().lower(), datetime.now().isoformat()),
        )
        db.commit()
    finally:
        db.close()
    return token


def verify_session(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    db = get_db()
    try:
        db.execute("SELECT * FROM sessions WHERE token = ?", (token,))
        return db.fetchone_dict()
    finally:
        db.close()


def delete_session(token: str):
    db = get_db()
    try:
        db.execute("DELETE FROM sessions WHERE token = ?", (token,))
        db.commit()
    finally:
        db.close()


def is_email_registered(email: str) -> bool:
    clean_email = email.strip().lower()
    db = get_db()
    try:
        db.execute("SELECT id FROM users WHERE email = ?", (clean_email,))
        return db.fetchone_dict() is not None
    finally:
        db.close()


def can_access_user_data(email: Optional[str], token: Optional[str]) -> bool:
    if not email or not email.strip():
        return True

    clean_email = email.strip().lower()
    if not is_email_registered(clean_email):
        return True

    sess = verify_session(token)
    if sess and sess["email"] == clean_email:
        return True
    return False


# --- Routine Operations ---

def get_routine_key(email: Optional[str] = None) -> str:
    if email and email.strip():
        clean = email.strip().lower()
        return f"user_routine:{clean}"
    return "user_routine"


def get_routine(email: Optional[str] = None) -> Dict[str, Any]:
    key = get_routine_key(email)
    db = get_db()
    try:
        db.execute("SELECT value FROM user_settings WHERE key = ?", (key,))
        row = db.fetchone_dict()

        if not row and email and email.strip():
            init_val = json.dumps(make_empty_routine())
            db.execute("INSERT INTO user_settings (key, value) VALUES (?, ?)", (key, init_val))
            db.commit()
            return json.loads(init_val)

        if row:
            try:
                return json.loads(row["value"])
            except Exception:
                pass
    finally:
        db.close()
    return make_empty_routine() if (email and email.strip()) else DEFAULT_ROUTINE


def save_routine(routine_data: Dict[str, Any], email: Optional[str] = None) -> Dict[str, Any]:
    key = get_routine_key(email)
    payload = json.dumps(routine_data)
    db = get_db()
    try:
        db.execute(
            """
            INSERT INTO user_settings (key, value)
            VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            """,
            (key, payload),
        )
        db.commit()
    finally:
        db.close()
    return routine_data


def update_exercise_weight(
    day_key: str,
    exercise_id: str,
    new_weight: float,
    email: Optional[str] = None,
    exercise_name: Optional[str] = None,
) -> Dict[str, Any]:
    """
    Met à jour la charge de travail et synchronise automatiquement sur tous les jours
    où apparaît le même exercice dans la routine hebdomadaire.
    """
    routine = get_routine(email)
    day_key = day_key.lower().strip()
    if day_key not in routine:
        return {"error": f"Jour {day_key} introuvable"}

    ex_found = None
    target_name = None
    for ex in routine[day_key].get("exercises", []):
        if (
            str(ex.get("id")) == str(exercise_id)
            or ex.get("name", "").lower() == str(exercise_id).lower()
            or (exercise_name and ex.get("name", "").strip().lower() == exercise_name.strip().lower())
        ):
            ex_found = ex
            target_name = ex.get("name", "").strip().lower()
            break

    # If still not found (e.g. cold serverless instance synced from client), match by name across all days
    if not ex_found and exercise_name:
        clean_target = exercise_name.strip().lower()
        for d_k, d_data in routine.items():
            for ex in d_data.get("exercises", []):
                if ex.get("name", "").strip().lower() == clean_target:
                    ex_found = ex
                    target_name = clean_target
                    break
            if ex_found:
                break

    if not ex_found or not target_name:
        return {"error": f"Exercice {exercise_id} introuvable"}

    new_w = float(new_weight)
    updated_days = []

    for d_k, d_data in routine.items():
        for e in d_data.get("exercises", []):
            if e.get("name", "").strip().lower() == target_name:
                if "initial_weight" not in e:
                    e["initial_weight"] = e.get("weight", 0)
                e["weight"] = new_w
                if d_k not in updated_days:
                    updated_days.append(d_k)

    save_routine(routine, email)

    clean_email = (email or "").strip().lower()
    db = get_db()
    try:
        db.execute(
            """
            INSERT INTO weight_history (id, exercise_name, day_key, weight, recorded_at, user_email)
            VALUES (?, ?, ?, ?, ?, ?)
            """,
            (str(uuid.uuid4()), ex_found["name"], day_key, new_w, datetime.now().isoformat(), clean_email),
        )
        db.commit()
    finally:
        db.close()

    return {"status": "success", "exercise": ex_found, "synced_days": updated_days}


def add_exercise(
    day_key: str,
    name: str,
    sets: int = 3,
    reps: str = "10",
    weight: float = 20.0,
    email: Optional[str] = None,
) -> Dict[str, Any]:
    routine = get_routine(email)
    day_key = day_key.lower().strip()
    if day_key not in routine:
        routine[day_key] = {"title": day_key.capitalize(), "is_rest": False, "exercises": []}

    routine[day_key]["is_rest"] = False
    new_ex = {
        "id": f"{day_key[:3]}_{str(uuid.uuid4())[:8]}",
        "name": name.strip(),
        "sets": int(sets),
        "reps": str(reps).strip(),
        "weight": float(weight),
        "initial_weight": float(weight),
    }
    routine[day_key]["exercises"].append(new_ex)
    save_routine(routine, email)
    return {"status": "success", "exercise": new_ex}


def delete_exercise(day_key: str, exercise_id: str, email: Optional[str] = None) -> Dict[str, Any]:
    routine = get_routine(email)
    day_key = day_key.lower().strip()
    if day_key in routine:
        routine[day_key]["exercises"] = [
            ex for ex in routine[day_key].get("exercises", [])
            if str(ex.get("id")) != str(exercise_id)
        ]
        save_routine(routine, email)
    return {"status": "success"}


def update_exercise(
    day_key: str,
    exercise_id: str,
    name: str,
    sets: int,
    reps: str,
    weight: float,
    new_day: Optional[str] = None,
    email: Optional[str] = None,
) -> Dict[str, Any]:
    routine = get_routine(email)
    day_key = day_key.lower().strip()
    target_day = (new_day or day_key).lower().strip()

    if day_key not in routine:
        return {"error": f"Jour {day_key} introuvable"}

    ex_found = None
    ex_idx = -1
    for idx, ex in enumerate(routine[day_key].get("exercises", [])):
        if str(ex.get("id")) == str(exercise_id):
            ex_found = ex
            ex_idx = idx
            break

    if not ex_found:
        return {"error": f"Exercice {exercise_id} introuvable"}

    old_name = ex_found.get("name", "").strip()
    old_weight = float(ex_found.get("weight", 0) or 0)
    clean_name = name.strip()
    new_weight = float(weight)

    ex_found["name"] = clean_name
    ex_found["sets"] = int(sets)
    ex_found["reps"] = str(reps).strip()
    if "initial_weight" not in ex_found:
        ex_found["initial_weight"] = old_weight
    ex_found["weight"] = new_weight

    # Move exercise to another day if requested
    if target_day != day_key:
        routine[day_key]["exercises"].pop(ex_idx)
        if target_day not in routine:
            routine[target_day] = {"title": target_day.capitalize(), "is_rest": False, "notes": "", "exercises": []}
        routine[target_day]["is_rest"] = False
        routine[target_day]["exercises"].append(ex_found)

    # Sync weight across other days with the same exercise name if weight changed
    if new_weight != old_weight:
        norm_name = clean_name.lower()
        for d_k, d_data in routine.items():
            for e in d_data.get("exercises", []):
                if e.get("name", "").strip().lower() == norm_name:
                    e["weight"] = new_weight

    save_routine(routine, email)

    clean_email = (email or "").strip().lower()
    db = get_db()
    try:
        # Preserve chart history if exercise was renamed
        if old_name and clean_name and old_name.lower() != clean_name.lower():
            if clean_email:
                db.execute(
                    "UPDATE weight_history SET exercise_name = ? WHERE LOWER(exercise_name) = ? AND user_email = ?",
                    (clean_name, old_name.lower(), clean_email),
                )
            else:
                db.execute(
                    "UPDATE weight_history SET exercise_name = ? WHERE LOWER(exercise_name) = ? AND user_email = ''",
                    (clean_name, old_name.lower()),
                )

        if new_weight != old_weight:
            db.execute(
                """
                INSERT INTO weight_history (id, exercise_name, day_key, weight, recorded_at, user_email)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (str(uuid.uuid4()), clean_name, target_day, new_weight, datetime.now().isoformat(), clean_email),
            )
        db.commit()
    finally:
        db.close()

    return {"status": "success", "exercise": ex_found, "day": target_day}


def get_progress_stats(email: Optional[str] = None) -> Dict[str, Any]:
    routine = get_routine(email)
    total_exercises = 0
    total_tracked_weight = 0.0
    progress_records = []

    for day_key, day_data in routine.items():
        for ex in day_data.get("exercises", []):
            total_exercises += 1
            w = float(ex.get("weight", 0) or 0)
            init_w = float(ex.get("initial_weight", w) or w)
            diff = round(w - init_w, 1)
            total_tracked_weight += w
            progress_records.append({
                "day": day_key.capitalize(),
                "exercise": ex.get("name"),
                "current_weight": w,
                "initial_weight": init_w,
                "diff": diff,
            })

    return {
        "total_exercises": total_exercises,
        "total_tracked_weight": round(total_tracked_weight, 1),
        "records": progress_records,
    }


def get_exercise_history(exercise_name: str, email: Optional[str] = None) -> Dict[str, Any]:
    clean_email = (email or "").strip().lower()
    routine = get_routine(email)

    ex_info = None
    day_found = ""
    for day_key, day_data in routine.items():
        for ex in day_data.get("exercises", []):
            if ex.get("name", "").lower() == exercise_name.lower() or str(ex.get("id")) == exercise_name:
                ex_info = ex
                day_found = day_key.capitalize()
                break
        if ex_info:
            break

    init_w = float(ex_info.get("initial_weight", ex_info.get("weight", 0))) if ex_info else 0.0
    current_w = float(ex_info.get("weight", 0)) if ex_info else 0.0
    resolved_name = ex_info.get("name") if ex_info else exercise_name

    db = get_db()
    try:
        if clean_email:
            db.execute(
                """
                SELECT weight, recorded_at
                FROM weight_history
                WHERE LOWER(exercise_name) = ? AND (user_email = ? OR user_email = '')
                ORDER BY recorded_at ASC
                """,
                (resolved_name.lower(), clean_email),
            )
        else:
            db.execute(
                """
                SELECT weight, recorded_at
                FROM weight_history
                WHERE LOWER(exercise_name) = ?
                ORDER BY recorded_at ASC
                """,
                (resolved_name.lower(),),
            )
        rows = db.fetchall_dict()
    finally:
        db.close()

    points = [
        {"weight": float(r["weight"]), "recorded_at": r["recorded_at"]}
        for r in rows
    ]

    if not points:
        points.append({"weight": init_w, "recorded_at": "Départ"})
        if current_w != init_w:
            points.append({"weight": current_w, "recorded_at": "Actuel"})
    elif len(points) == 1 and points[0]["weight"] != current_w:
        points.append({"weight": current_w, "recorded_at": "Actuel"})

    diff = round(current_w - init_w, 1)

    return {
        "exercise_name": resolved_name,
        "day": day_found,
        "initial_weight": init_w,
        "current_weight": current_w,
        "diff": diff,
        "history": points,
    }


# --- Shareable Workout Links ---

def create_shared_routine(routine_data: Dict[str, Any], title: str = "Programme GymTrack") -> Dict[str, Any]:
    share_id = secrets.token_urlsafe(6).replace("-", "").replace("_", "")[:8].lower()
    now_iso = datetime.now().isoformat()
    db = get_db()
    try:
        db.execute(
            """
            INSERT INTO shared_routines (id, title, routine_json, created_at)
            VALUES (?, ?, ?, ?)
            """,
            (share_id, title.strip() or "Programme GymTrack", json.dumps(routine_data), now_iso),
        )
        db.commit()
    finally:
        db.close()
    return {"share_id": share_id, "title": title, "created_at": now_iso}


def get_shared_routine(share_id: str) -> Optional[Dict[str, Any]]:
    clean_id = (share_id or "").strip().lower()
    if not clean_id:
        return None
    db = get_db()
    try:
        db.execute("SELECT id, title, routine_json, created_at FROM shared_routines WHERE id = ?", (clean_id,))
        row = db.fetchone_dict()
    finally:
        db.close()

    if not row:
        return None
    try:
        routine = json.loads(row["routine_json"])
    except Exception:
        return None
    return {
        "id": row["id"],
        "title": row["title"],
        "routine": routine,
        "created_at": row["created_at"],
    }


# --- Daily Water Tracking ---

def _water_key(day_str: str, email: Optional[str] = None) -> str:
    owner = email.strip().lower() if (email and email.strip()) else "guest"
    return f"water:{owner}:{day_str}"


def get_water_intake(day_str: Optional[str] = None, email: Optional[str] = None) -> Dict[str, Any]:
    day = (day_str or datetime.now().strftime("%Y-%m-%d")).strip()
    key = _water_key(day, email)
    db = get_db()
    try:
        db.execute("SELECT value FROM user_settings WHERE key = ?", (key,))
        row = db.fetchone_dict()
    finally:
        db.close()

    if row:
        try:
            data = json.loads(row["value"])
            glasses = max(0, int(data.get("glasses", 0)))
            goal_glasses = max(1, int(data.get("goal_glasses", 10)))
            return {
                "date": day,
                "glasses": glasses,
                "ml": glasses * 250,
                "goal_glasses": goal_glasses,
                "goal_ml": goal_glasses * 250,
            }
        except Exception:
            pass

    return {
        "date": day,
        "glasses": 0,
        "ml": 0,
        "goal_glasses": 10,
        "goal_ml": 2500,
    }


def set_water_intake(
    glasses: int,
    day_str: Optional[str] = None,
    goal_glasses: int = 10,
    email: Optional[str] = None,
) -> Dict[str, Any]:
    day = (day_str or datetime.now().strftime("%Y-%m-%d")).strip()
    clean_glasses = max(0, min(40, int(glasses)))
    clean_goal = max(1, min(30, int(goal_glasses)))
    payload = {"glasses": clean_glasses, "goal_glasses": clean_goal}
    key = _water_key(day, email)

    db = get_db()
    try:
        db.execute(
            """
            INSERT INTO user_settings (key, value)
            VALUES (?, ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value
            """,
            (key, json.dumps(payload)),
        )
        db.commit()
    finally:
        db.close()

    return {
        "date": day,
        "glasses": clean_glasses,
        "ml": clean_glasses * 250,
        "goal_glasses": clean_goal,
        "goal_ml": clean_goal * 250,
    }
