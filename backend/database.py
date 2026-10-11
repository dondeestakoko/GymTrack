import sqlite3
import json
import uuid
from datetime import datetime
from typing import List, Dict, Any, Optional
from backend import config

def get_connection():
    conn = sqlite3.connect(config.DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn

def init_db():
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS programs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        description TEXT,
        target_days_per_week INTEGER DEFAULT 3,
        data_json TEXT NOT NULL,
        created_at TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS workouts (
        id TEXT PRIMARY KEY,
        program_id TEXT,
        program_name TEXT,
        day_name TEXT NOT NULL,
        started_at TEXT NOT NULL,
        completed_at TEXT,
        total_volume_kg REAL DEFAULT 0.0,
        total_sets INTEGER DEFAULT 0,
        duration_seconds INTEGER DEFAULT 0,
        exercises_json TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS bodyweight (
        id TEXT PRIMARY KEY,
        weight_kg REAL NOT NULL,
        recorded_at TEXT NOT NULL
    );
    """)

    cursor.execute("""
    CREATE TABLE IF NOT EXISTS user_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
    );
    """)

    conn.commit()

    # Si aucun programme n'existe, insérer un programme de démarrage complet (PPL)
    cursor.execute("SELECT COUNT(*) FROM programs")
    count = cursor.fetchone()[0]
    if count == 0:
        default_ppl = {
            "name": "Push Pull Legs (PPL) - Fondations & Force",
            "description": "Programme classique et ultra-efficace en 3 séances pour progresser en masse et en force.",
            "target_days_per_week": 3,
            "days": [
                {
                    "name": "Jour 1 : Push (Pectoraux, Épaules, Triceps)",
                    "focus": "Pectoraux / Épaules / Triceps",
                    "exercises": [
                        {
                            "name": "Développé couché à la barre",
                            "muscle_group": "Poitrine",
                            "sets": 4,
                            "reps": "8-10",
                            "starting_weight": 60.0,
                            "rest_seconds": 120,
                            "notes": "Descente contrôlée, pieds bien ancrés au sol"
                        },
                        {
                            "name": "Développé incliné aux haltères",
                            "muscle_group": "Poitrine",
                            "sets": 3,
                            "reps": "10-12",
                            "starting_weight": 22.0,
                            "rest_seconds": 90,
                            "notes": "Banc incliné à 30 degrés pour cibler le haut des pecs"
                        },
                        {
                            "name": "Développé militaire barre ou haltères",
                            "muscle_group": "Épaules",
                            "sets": 3,
                            "reps": "8-10",
                            "starting_weight": 35.0,
                            "rest_seconds": 90,
                            "notes": "Gainage des abdos pour protéger les lombaires"
                        },
                        {
                            "name": "Élévations latérales aux haltères",
                            "muscle_group": "Épaules",
                            "sets": 4,
                            "reps": "12-15",
                            "starting_weight": 10.0,
                            "rest_seconds": 60,
                            "notes": "Contrôle en haut du mouvement"
                        },
                        {
                            "name": "Extensions triceps à la poulie haute",
                            "muscle_group": "Bras",
                            "sets": 3,
                            "reps": "12",
                            "starting_weight": 25.0,
                            "rest_seconds": 60,
                            "notes": "Coudes verrouillés le long du corps"
                        }
                    ]
                },
                {
                    "name": "Jour 2 : Pull (Dos, Arrière d'épaules, Biceps)",
                    "focus": "Dos / Biceps",
                    "exercises": [
                        {
                            "name": "Tractions pronation ou Tirage vertical",
                            "muscle_group": "Dos",
                            "sets": 4,
                            "reps": "8-10",
                            "starting_weight": 55.0,
                            "rest_seconds": 90,
                            "notes": "Tirer avec les coudes, serrer les omoplates"
                        },
                        {
                            "name": "Rowing barre buste penché",
                            "muscle_group": "Dos",
                            "sets": 4,
                            "reps": "8-10",
                            "starting_weight": 50.0,
                            "rest_seconds": 90,
                            "notes": "Dos bien droit et gainé"
                        },
                        {
                            "name": "Face Pulls à la poulie",
                            "muscle_group": "Épaules",
                            "sets": 3,
                            "reps": "15",
                            "starting_weight": 20.0,
                            "rest_seconds": 60,
                            "notes": "Excellente santé des épaules"
                        },
                        {
                            "name": "Curl biceps barre EZ",
                            "muscle_group": "Bras",
                            "sets": 3,
                            "reps": "10-12",
                            "starting_weight": 25.0,
                            "rest_seconds": 60,
                            "notes": "Pas d'élan avec le bassin"
                        },
                        {
                            "name": "Curl marteau aux haltères",
                            "muscle_group": "Bras",
                            "sets": 3,
                            "reps": "12",
                            "starting_weight": 12.0,
                            "rest_seconds": 60,
                            "notes": "Travail du brachial antérieur et avant-bras"
                        }
                    ]
                },
                {
                    "name": "Jour 3 : Legs & Abdos (Quadriceps, Ischios, Mollets)",
                    "focus": "Bas du corps / Abdos",
                    "exercises": [
                        {
                            "name": "Squat à la barre guidée ou libre",
                            "muscle_group": "Jambes",
                            "sets": 4,
                            "reps": "8-10",
                            "starting_weight": 70.0,
                            "rest_seconds": 120,
                            "notes": "Descendre au moins aux cuisses parallèles"
                        },
                        {
                            "name": "Presse à cuisses",
                            "muscle_group": "Jambes",
                            "sets": 3,
                            "reps": "10-12",
                            "starting_weight": 120.0,
                            "rest_seconds": 90,
                            "notes": "Ne pas verrouiller complètement les genoux"
                        },
                        {
                            "name": "Leg Curl ischios allongé ou assis",
                            "muscle_group": "Jambes",
                            "sets": 3,
                            "reps": "12",
                            "starting_weight": 40.0,
                            "rest_seconds": 60,
                            "notes": "Contraction maximale à chaque répétition"
                        },
                        {
                            "name": "Mollets debout à la machine",
                            "muscle_group": "Jambes",
                            "sets": 4,
                            "reps": "15",
                            "starting_weight": 50.0,
                            "rest_seconds": 60,
                            "notes": "Pause de 1s en bas pour éliminer l'élan élastique"
                        },
                        {
                            "name": "Relevés de jambes suspendu (Abdos)",
                            "muscle_group": "Abdos",
                            "sets": 3,
                            "reps": "15",
                            "starting_weight": 0.0,
                            "rest_seconds": 45,
                            "notes": "Enrouler le bassin vers le haut"
                        }
                    ]
                }
            ]
        }
        prog_id = str(uuid.uuid4())
        cursor.execute("""
            INSERT INTO programs (id, name, description, target_days_per_week, data_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        """, (
            prog_id,
            default_ppl["name"],
            default_ppl["description"],
            default_ppl["target_days_per_week"],
            json.dumps(default_ppl),
            datetime.now().isoformat()
        ))
        
        # Poids de corps initial par défaut
        cursor.execute("""
            INSERT INTO bodyweight (id, weight_kg, recorded_at)
            VALUES (?, ?, ?)
        """, (str(uuid.uuid4()), 75.0, datetime.now().isoformat()))
        
        conn.commit()

    conn.close()

# --- Program CRUD ---

def get_programs() -> List[Dict[str, Any]]:
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM programs ORDER BY created_at DESC")
    rows = cursor.fetchall()
    results = []
    for r in rows:
        data = json.loads(r["data_json"])
        data["id"] = r["id"]
        data["created_at"] = r["created_at"]
        results.append(data)
    conn.close()
    return results

def get_program(program_id: str) -> Optional[Dict[str, Any]]:
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM programs WHERE id = ?", (program_id,))
    row = cursor.fetchone()
    conn.close()
    if row:
        data = json.loads(row["data_json"])
        data["id"] = row["id"]
        data["created_at"] = row["created_at"]
        return data
    return None

def save_program(program_data: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_connection()
    cursor = conn.cursor()
    prog_id = program_data.get("id") or str(uuid.uuid4())
    program_data["id"] = prog_id
    now = datetime.now().isoformat()
    if "created_at" not in program_data:
        program_data["created_at"] = now

    name = program_data.get("name", "Programme sans titre")
    description = program_data.get("description", "")
    target_days = program_data.get("target_days_per_week", len(program_data.get("days", [])))

    cursor.execute("""
        INSERT INTO programs (id, name, description, target_days_per_week, data_json, created_at)
        VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            name=excluded.name,
            description=excluded.description,
            target_days_per_week=excluded.target_days_per_week,
            data_json=excluded.data_json
    """, (prog_id, name, description, target_days, json.dumps(program_data), program_data["created_at"]))
    
    conn.commit()
    conn.close()
    return program_data

def delete_program(program_id: str) -> bool:
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("DELETE FROM programs WHERE id = ?", (program_id,))
    deleted = cursor.rowcount > 0
    conn.commit()
    conn.close()
    return deleted

# --- Workouts CRUD ---

def get_workouts(limit: int = 50) -> List[Dict[str, Any]]:
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT * FROM workouts ORDER BY started_at DESC LIMIT ?", (limit,))
    rows = cursor.fetchall()
    workouts = []
    for r in rows:
        exercises = json.loads(r["exercises_json"])
        workouts.append({
            "id": r["id"],
            "program_id": r["program_id"],
            "program_name": r["program_name"],
            "day_name": r["day_name"],
            "started_at": r["started_at"],
            "completed_at": r["completed_at"],
            "total_volume_kg": r["total_volume_kg"],
            "total_sets": r["total_sets"],
            "duration_seconds": r["duration_seconds"],
            "exercises": exercises
        })
    conn.close()
    return workouts

def save_workout(workout_data: Dict[str, Any]) -> Dict[str, Any]:
    conn = get_connection()
    cursor = conn.cursor()
    workout_id = workout_data.get("id") or str(uuid.uuid4())
    workout_data["id"] = workout_id

    # Calcul du volume total et du nombre de séries
    total_volume = 0.0
    total_sets = 0
    exercises = workout_data.get("exercises", [])
    
    for ex in exercises:
        for s in ex.get("sets", []):
            if s.get("completed", True):
                total_sets += 1
                w = float(s.get("weight", 0) or 0)
                r = int(s.get("actual_reps", 0) or 0)
                total_volume += (w * r)

    workout_data["total_volume_kg"] = round(total_volume, 1)
    workout_data["total_sets"] = total_sets

    cursor.execute("""
        INSERT INTO workouts (id, program_id, program_name, day_name, started_at, completed_at, total_volume_kg, total_sets, duration_seconds, exercises_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
            completed_at=excluded.completed_at,
            total_volume_kg=excluded.total_volume_kg,
            total_sets=excluded.total_sets,
            duration_seconds=excluded.duration_seconds,
            exercises_json=excluded.exercises_json
    """, (
        workout_id,
        workout_data.get("program_id", ""),
        workout_data.get("program_name", "Séance Libre"),
        workout_data.get("day_name", "Entraînement"),
        workout_data.get("started_at", datetime.now().isoformat()),
        workout_data.get("completed_at", datetime.now().isoformat()),
        workout_data["total_volume_kg"],
        total_sets,
        workout_data.get("duration_seconds", 0),
        json.dumps(exercises)
    ))

    conn.commit()
    conn.close()
    return workout_data

# --- Stats & Records ---

def get_stats() -> Dict[str, Any]:
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT COUNT(*) FROM workouts")
    total_workouts = cursor.fetchone()[0]

    cursor.execute("SELECT SUM(total_volume_kg), SUM(duration_seconds) FROM workouts")
    row_sum = cursor.fetchone()
    total_volume_kg = round(row_sum[0] or 0.0, 1)
    total_duration_sec = row_sum[1] or 0

    cursor.execute("SELECT COUNT(*) FROM programs")
    total_programs = cursor.fetchone()[0]

    # Records personnels (PR) par exercice
    cursor.execute("SELECT exercises_json FROM workouts")
    workout_rows = cursor.fetchall()
    prs: Dict[str, Dict[str, Any]] = {}

    for w_row in workout_rows:
        exercises = json.loads(w_row["exercises_json"])
        for ex in exercises:
            ex_name = ex.get("name", "").strip()
            if not ex_name:
                continue
            for s in ex.get("sets", []):
                if s.get("completed", True):
                    weight = float(s.get("weight", 0) or 0)
                    reps = int(s.get("actual_reps", 0) or 0)
                    if ex_name not in prs or weight > prs[ex_name]["max_weight"]:
                        prs[ex_name] = {
                            "exercise": ex_name,
                            "muscle_group": ex.get("muscle_group", "Autre"),
                            "max_weight": weight,
                            "reps_at_max": reps
                        }

    # Historique de poids de corps
    cursor.execute("SELECT weight_kg, recorded_at FROM bodyweight ORDER BY recorded_at ASC")
    bw_rows = cursor.fetchall()
    bodyweight_history = [{"weight_kg": r["weight_kg"], "recorded_at": r["recorded_at"]} for r in bw_rows]

    conn.close()

    # Top 5 records
    sorted_prs = sorted(prs.values(), key=lambda x: x["max_weight"], reverse=True)

    return {
        "total_workouts": total_workouts,
        "total_volume_kg": total_volume_kg,
        "total_duration_minutes": round(total_duration_sec / 60, 1),
        "total_programs": total_programs,
        "personal_records": sorted_prs,
        "bodyweight_history": bodyweight_history,
        "latest_bodyweight": bodyweight_history[-1]["weight_kg"] if bodyweight_history else 75.0
    }

def record_bodyweight(weight_kg: float) -> Dict[str, Any]:
    conn = get_connection()
    cursor = conn.cursor()
    entry_id = str(uuid.uuid4())
    now = datetime.now().isoformat()
    cursor.execute("""
        INSERT INTO bodyweight (id, weight_kg, recorded_at)
        VALUES (?, ?, ?)
    """, (entry_id, weight_kg, now))
    conn.commit()
    conn.close()
    return {"id": entry_id, "weight_kg": weight_kg, "recorded_at": now}

