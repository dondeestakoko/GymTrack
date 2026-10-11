import sqlite3
import json
import uuid
import hashlib
import secrets
from datetime import datetime
from typing import List, Dict, Any, Optional
from backend import config

def get_connection():
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

DEFAULT_ROUTINE = {
    "lundi": {
        "title": "Lundi — Repos + Jeûne",
        "is_rest": True,
        "notes": "🌙 Pas de musculation. Récupération & hydratation.",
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
        "notes": "🌙 Récupération complète. Pas de musculation. 5g créatine au repas.",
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
        "title": "Samedi — Upper + Spécial Bras 🔥",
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
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS user_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS weight_history (
        id TEXT PRIMARY KEY,
        exercise_name TEXT NOT NULL,
        day_key TEXT NOT NULL,
        weight REAL NOT NULL,
        recorded_at TEXT NOT NULL,
        user_email TEXT DEFAULT ''
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT UNIQUE NOT NULL,
        password_hash TEXT,
        salt TEXT,
        google_id TEXT,
        created_at TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        email TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    """)

    # Migration douce si colonnes absentes
    cursor.execute("PRAGMA table_info(weight_history)")
    cols = [col[1] for col in cursor.fetchall()]
    if "user_email" not in cols:
        cursor.execute("ALTER TABLE weight_history ADD COLUMN user_email TEXT DEFAULT ''")

    conn.commit()

    # Initialiser la routine par défaut si absente
    cursor.execute("SELECT value FROM user_settings WHERE key = 'user_routine'")
    row = cursor.fetchone()
    if not row:
        cursor.execute("INSERT INTO user_settings (key, value) VALUES ('user_routine', ?)", (json.dumps(DEFAULT_ROUTINE),))
        conn.commit()

    conn.close()

# --- User & Session Operations ---

def create_user(email: str, password: Optional[str] = None, google_id: Optional[str] = None) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
    existing = cursor.fetchone()
    if existing:
        conn.close()
        raise ValueError("Un compte existe déjà avec cette adresse.")

    user_id = str(uuid.uuid4())
    pw_hash, salt = (None, None)
    if password:
        pw_hash, salt = hash_password(password)

    cursor.execute("""
        INSERT INTO users (id, email, password_hash, salt, google_id, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (user_id, clean_email, pw_hash, salt, google_id, datetime.now().isoformat()))
    conn.commit()
    conn.close()

    # Initialiser sa routine si pas encore fait
    get_routine(clean_email)

    return {"id": user_id, "email": clean_email}

def authenticate_user(email: str, password: str) -> Optional[Dict[str, Any]]:
    clean_email = email.strip().lower()
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
    user = cursor.fetchone()
    conn.close()

    if not user or not user["password_hash"] or not user["salt"]:
        return None

    if verify_password(password, user["password_hash"], user["salt"]):
        return dict(user)
    return None

def get_or_create_google_user(email: str, google_id: str) -> Dict[str, Any]:
    clean_email = email.strip().lower()
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM users WHERE email = ?", (clean_email,))
    user = cursor.fetchone()

    if not user:
        user_id = str(uuid.uuid4())
        cursor.execute("""
            INSERT INTO users (id, email, google_id, created_at)
            VALUES (?, ?, ?, ?)
        """, (user_id, clean_email, google_id, datetime.now().isoformat()))
        conn.commit()
        user_data = {"id": user_id, "email": clean_email, "google_id": google_id}
    else:
        user_data = dict(user)
        if not user["google_id"]:
            cursor.execute("UPDATE users SET google_id = ? WHERE email = ?", (google_id, clean_email))
            conn.commit()

    conn.close()
    get_routine(clean_email)
    return user_data

def create_session(user_id: str, email: str) -> str:
    token = secrets.token_hex(32)
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO sessions (token, user_id, email, created_at)
        VALUES (?, ?, ?, ?)
    """, (token, user_id, email.strip().lower(), datetime.now().isoformat()))
    conn.commit()
    conn.close()
    return token

def verify_session(token: Optional[str]) -> Optional[Dict[str, Any]]:
    if not token:
        return None
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM sessions WHERE token = ?", (token,))
    row = cursor.fetchone()
    conn.close()
    if row:
        return dict(row)
    return None

def delete_session(token: str):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM sessions WHERE token = ?", (token,))
    conn.commit()
    conn.close()

def is_email_registered(email: str) -> bool:
    clean_email = email.strip().lower()
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT id FROM users WHERE email = ?", (clean_email,))
    row = cursor.fetchone()
    conn.close()
    return row is not None

def can_access_user_data(email: Optional[str], token: Optional[str]) -> bool:
    """
    Sécurité : Si l'email est enregistré dans la table users, un token valide
    appartenant à cet email est obligatoire pour accéder aux données.
    """
    if not email or not email.strip():
        return True # Mode invité local

    clean_email = email.strip().lower()
    if not is_email_registered(clean_email):
        # Email non enregistré : accès autorisé (compatibilité ou première utilisation)
        return True

    # Email protégé par mot de passe / Google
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
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT value FROM user_settings WHERE key = ?", (key,))
    row = cursor.fetchone()

    # Si l'utilisateur connecté n'a pas encore de routine propre, initialiser avec la routine par défaut
    if not row and email and email.strip():
        cursor.execute("SELECT value FROM user_settings WHERE key = 'user_routine'")
        default_row = cursor.fetchone()
        init_val = default_row["value"] if default_row else json.dumps(DEFAULT_ROUTINE)
        cursor.execute("INSERT INTO user_settings (key, value) VALUES (?, ?)", (key, init_val))
        conn.commit()
        conn.close()
        try:
            return json.loads(init_val)
        except Exception:
            return DEFAULT_ROUTINE

    conn.close()
    if row:
        try:
            return json.loads(row["value"])
        except Exception:
            pass
    return DEFAULT_ROUTINE

def save_routine(routine_data: Dict[str, Any], email: Optional[str] = None) -> Dict[str, Any]:
    key = get_routine_key(email)
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO user_settings (key, value)
        VALUES (?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value
    """, (key, json.dumps(routine_data)))
    conn.commit()
    conn.close()
    return routine_data

def update_exercise_weight(day_key: str, exercise_id: str, new_weight: float, email: Optional[str] = None) -> Dict[str, Any]:
    """
    Met à jour la charge de travail.
    SYNCHRONISE AUTOMATIQUEMENT LA NOUVELLE CHARGE SUR TOUS LES JOURS
    où apparaît le même exercice dans la routine hebdomadaire !
    """
    routine = get_routine(email)
    day_key = day_key.lower().strip()
    if day_key not in routine:
        return {"error": f"Jour {day_key} introuvable"}

    # Identifier l'exercice cible
    ex_found = None
    target_name = None
    for ex in routine[day_key].get("exercises", []):
        if str(ex.get("id")) == str(exercise_id) or ex.get("name", "").lower() == exercise_id.lower():
            ex_found = ex
            target_name = ex.get("name", "").strip().lower()
            break

    if not ex_found or not target_name:
        return {"error": f"Exercice {exercise_id} introuvable"}

    new_w = float(new_weight)
    updated_days = []

    # SYNCHRONISATION MULTI-JOURS : mettre à jour sur TOUS les jours de la semaine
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
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("""
        INSERT INTO weight_history (id, exercise_name, day_key, weight, recorded_at, user_email)
        VALUES (?, ?, ?, ?, ?, ?)
    """, (str(uuid.uuid4()), ex_found["name"], day_key, new_w, datetime.now().isoformat(), clean_email))
    conn.commit()
    conn.close()

    return {"status": "success", "exercise": ex_found, "synced_days": updated_days}

def add_exercise(day_key: str, name: str, sets: int = 3, reps: str = "10", weight: float = 20.0, email: Optional[str] = None) -> Dict[str, Any]:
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
        "initial_weight": float(weight)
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
                "diff": diff
            })

    return {
        "total_exercises": total_exercises,
        "total_tracked_weight": round(total_tracked_weight, 1),
        "records": progress_records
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

    conn = get_connection()
    cursor = conn.cursor()

    if clean_email:
        cursor.execute("""
            SELECT weight, recorded_at 
            FROM weight_history 
            WHERE LOWER(exercise_name) = ? AND (user_email = ? OR user_email = '')
            ORDER BY recorded_at ASC
        """, (resolved_name.lower(), clean_email))
    else:
        cursor.execute("""
            SELECT weight, recorded_at 
            FROM weight_history 
            WHERE LOWER(exercise_name) = ?
            ORDER BY recorded_at ASC
        """, (resolved_name.lower(),))

    rows = cursor.fetchall()
    conn.close()

    points = []
    for r in rows:
        points.append({
            "weight": float(r["weight"]),
            "recorded_at": r["recorded_at"]
        })

    if not points:
        points.append({
            "weight": init_w,
            "recorded_at": "Départ"
        })
        if current_w != init_w:
            points.append({
                "weight": current_w,
                "recorded_at": "Actuel"
            })
    elif len(points) == 1 and points[0]["weight"] != current_w:
        points.append({
            "weight": current_w,
            "recorded_at": "Actuel"
        })

    diff = round(current_w - init_w, 1)

    return {
        "exercise_name": resolved_name,
        "day": day_found,
        "initial_weight": init_w,
        "current_weight": current_w,
        "diff": diff,
        "history": points
    }
