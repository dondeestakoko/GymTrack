import os
from pathlib import Path
from typing import Dict, Any, Optional
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend import config, database, groq_service

# Initialisation de la base de données
database.init_db()

app = FastAPI(
    title="GymTrack API",
    description="Application de musculation épurée : Routine, IA, Suivi & Graphique multi-plateformes",
    version="2.1.0"
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Pydantic Models ---

class ParseTextRequest(BaseModel):
    text: str
    email: Optional[str] = None

class AddExerciseRequest(BaseModel):
    day: str
    name: str
    sets: Optional[int] = 3
    reps: Optional[str] = "10"
    weight: Optional[float] = 20.0
    email: Optional[str] = None

class UpdateWeightRequest(BaseModel):
    day: str
    exercise_id: str
    weight: float
    email: Optional[str] = None

class SyncUserRoutineRequest(BaseModel):
    email: str
    routine: Dict[str, Any]

# --- Routes API ---

@app.get("/api/health")
def health():
    return {"status": "ok", "app": "GymTrack"}

@app.get("/api/routine")
def get_user_routine(email: Optional[str] = None):
    return database.get_routine(email)

@app.post("/api/routine")
def save_user_routine(routine_data: Dict[str, Any], email: Optional[str] = None):
    return database.save_routine(routine_data, email)

@app.post("/api/routine/exercise")
def add_routine_exercise(req: AddExerciseRequest):
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Le nom de l'exercice est obligatoire.")
    return database.add_exercise(req.day, req.name, req.sets or 3, req.reps or "10", req.weight or 0.0, req.email)

@app.put("/api/routine/weight")
def update_weight(req: UpdateWeightRequest):
    res = database.update_exercise_weight(req.day, req.exercise_id, req.weight, req.email)
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return res

@app.delete("/api/routine/exercise/{day}/{exercise_id}")
def delete_routine_exercise(day: str, exercise_id: str, email: Optional[str] = None):
    return database.delete_exercise(day, exercise_id, email)

@app.get("/api/progress")
def get_progress(email: Optional[str] = None):
    return database.get_progress_stats(email)

@app.get("/api/progress/history")
def get_exercise_history(exercise: str = Query(...), email: Optional[str] = None):
    if not exercise.strip():
        raise HTTPException(status_code=400, detail="Le nom de l'exercice est requis.")
    return database.get_exercise_history(exercise, email)

# --- Parseur IA (Groq ou Local) ---

@app.post("/api/ai/parse")
def parse_and_apply_text(req: ParseTextRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Veuillez renseigner un texte.")
    
    parsed = groq_service.parse_workout_program(req.text)
    
    # Convertir le format parsed en structure routine hebdomadaire
    routine = database.get_routine(req.email)
    days_map = {
        "lundi": "Lundi", "mardi": "Mardi", "mercredi": "Mercredi",
        "jeudi": "Jeudi", "vendredi": "Vendredi", "samedi": "Samedi", "dimanche": "Dimanche"
    }

    for day_obj in parsed.get("days", []):
        dow = (day_obj.get("day_of_week") or "").lower().strip()
        if dow in days_map:
            is_rest = bool(day_obj.get("is_rest", False))
            title = day_obj.get("name") or f"{days_map[dow]} — Entraînement"
            notes = " • ".join(day_obj.get("nutrition_notes", [])) if is_rest else (day_obj.get("tips") or "")
            
            exs = []
            for idx, ex in enumerate(day_obj.get("exercises", [])):
                w = float(ex.get("starting_weight", 20.0) or 20.0)
                exs.append({
                    "id": f"{dow[:3]}_{idx+1}_{os.urandom(3).hex()}",
                    "name": ex.get("name", "Exercice"),
                    "sets": int(ex.get("sets", 3) or 3),
                    "reps": str(ex.get("reps", "10")),
                    "weight": w,
                    "initial_weight": w
                })
            
            routine[dow] = {
                "title": title,
                "is_rest": is_rest,
                "notes": notes,
                "exercises": exs
            }

    database.save_routine(routine, req.email)
    return {"status": "success", "routine": routine}

# --- Frontend Static Files & SPA Routing ---

frontend_path = config.FRONTEND_DIR

if frontend_path.exists():
    app.mount("/static", StaticFiles(directory=str(frontend_path)), name="static")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        target = frontend_path / full_path
        if target.is_file():
            return FileResponse(target)
        index_file = frontend_path / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        return {"error": "Frontend non trouvé"}
