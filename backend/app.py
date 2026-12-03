import os
import urllib.request
import json
from pathlib import Path
from typing import Dict, Any, Optional
from fastapi import FastAPI, HTTPException, Query, Header
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend import config, database, groq_service

# Initialisation de la base de données
database.init_db()

app = FastAPI(
    title="GymTrack API",
    description="Application de musculation épurée : Routine, IA, Suivi & Graphique multi-plateformes avec authentification sécurisée",
    version="2.2.0"
)

# CORS
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# --- Security Helper ---

def extract_token(authorization: Optional[str] = None, token_query: Optional[str] = None) -> Optional[str]:
    if authorization and authorization.startswith("Bearer "):
        return authorization.split("Bearer ")[1].strip()
    if token_query:
        return token_query.strip()
    return None

def enforce_access(email: Optional[str], token: Optional[str]):
    if email and email.strip():
        if not database.can_access_user_data(email, token):
            raise HTTPException(
                status_code=401,
                detail="Accès non autorisé à ce compte. Veuillez vous connecter avec vos identifiants."
            )

# --- Pydantic Models ---

class RegisterRequest(BaseModel):
    email: str
    password: str

class LoginRequest(BaseModel):
    email: str
    password: str

class GoogleAuthRequest(BaseModel):
    credential: str

class LogoutRequest(BaseModel):
    token: str

class ParseTextRequest(BaseModel):
    text: str
    email: Optional[str] = None

class GenerateRoutineRequest(BaseModel):
    prompt: Optional[str] = ""
    preset: Optional[str] = None
    email: Optional[str] = None

class CreateShareRequest(BaseModel):
    title: Optional[str] = "Programme GymTrack"
    email: Optional[str] = None

class UpdateWaterRequest(BaseModel):
    glasses: int
    date: Optional[str] = None
    goal_glasses: Optional[int] = 10
    email: Optional[str] = None

class AddExerciseRequest(BaseModel):
    day: str
    name: str
    sets: Optional[int] = 3
    reps: Optional[str] = "10"
    weight: Optional[float] = 20.0
    email: Optional[str] = None

class UpdateExerciseRequest(BaseModel):
    day: str
    exercise_id: str
    name: str
    sets: Optional[int] = 3
    reps: Optional[str] = "10"
    weight: Optional[float] = 20.0
    new_day: Optional[str] = None
    email: Optional[str] = None

class UpdateWeightRequest(BaseModel):
    day: str
    exercise_id: str
    weight: float
    exercise_name: Optional[str] = None
    email: Optional[str] = None

# --- Routes Authentification ---

@app.post("/api/auth/register")
def register(req: RegisterRequest):
    if not req.email or "@" not in req.email:
        raise HTTPException(status_code=400, detail="Adresse email invalide.")
    if len(req.password.strip()) < 4:
        raise HTTPException(status_code=400, detail="Le mot de passe doit contenir au moins 4 caractères.")

    try:
        user = database.create_user(req.email, req.password)
        token = database.create_session(user["id"], user["email"])
        return {"status": "success", "token": token, "email": user["email"]}
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/api/auth/login")
def login(req: LoginRequest):
    user = database.authenticate_user(req.email, req.password)
    if not user:
        raise HTTPException(status_code=401, detail="Adresse email ou mot de passe incorrect.")

    token = database.create_session(user["id"], user["email"])
    return {"status": "success", "token": token, "email": user["email"]}

@app.post("/api/auth/google")
def google_auth(req: GoogleAuthRequest):
    if not req.credential:
        raise HTTPException(status_code=400, detail="Token Google manquant.")

    try:
        # Vérification du token auprès de Google
        url = f"https://oauth2.googleapis.com/tokeninfo?id_token={req.credential}"
        req_obj = urllib.request.Request(url, headers={"User-Agent": "GymTrack-App"})
        with urllib.request.urlopen(req_obj, timeout=5) as resp:
            data = json.loads(resp.read().decode("utf-8"))

        email = data.get("email")
        google_id = data.get("sub")

        if not email:
            raise HTTPException(status_code=400, detail="Token Google invalide ou sans email.")

        user = database.get_or_create_google_user(email, google_id)
        token = database.create_session(user["id"], user["email"])
        return {"status": "success", "token": token, "email": user["email"]}
    except Exception as e:
        raise HTTPException(status_code=401, detail=f"Échec de l'authentification Google : {str(e)}")

@app.post("/api/auth/logout")
def logout(req: LogoutRequest):
    if req.token:
        database.delete_session(req.token)
    return {"status": "success"}

# --- Routes Routine & Suivi ---

@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "app": "GymTrack",
        "storage_mode": database.get_storage_mode(),
        "persistent": database.get_storage_mode() in ("postgres", "sqlite_local"),
    }

@app.get("/api/routine")
def get_user_routine(
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    return database.get_routine(email)

@app.post("/api/routine")
def save_user_routine(
    routine_data: Dict[str, Any],
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    return database.save_routine(routine_data, email)

@app.post("/api/routine/exercise")
def add_routine_exercise(
    req: AddExerciseRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Le nom de l'exercice est obligatoire.")
    return database.add_exercise(req.day, req.name, req.sets or 3, req.reps or "10", req.weight or 0.0, req.email)

@app.put("/api/routine/exercise")
def update_routine_exercise(
    req: UpdateExerciseRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    if not req.name.strip():
        raise HTTPException(status_code=400, detail="Le nom de l'exercice est obligatoire.")
    res = database.update_exercise(
        req.day,
        req.exercise_id,
        req.name,
        req.sets or 3,
        req.reps or "10",
        req.weight if req.weight is not None else 0.0,
        new_day=req.new_day,
        email=req.email,
    )
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return res

@app.put("/api/routine/weight")
def update_weight(
    req: UpdateWeightRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    res = database.update_exercise_weight(
        req.day,
        req.exercise_id,
        req.weight,
        req.email,
        exercise_name=req.exercise_name,
    )
    if "error" in res:
        raise HTTPException(status_code=404, detail=res["error"])
    return res

@app.delete("/api/routine/exercise/{day}/{exercise_id}")
def delete_routine_exercise(
    day: str,
    exercise_id: str,
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    return database.delete_exercise(day, exercise_id, email)

@app.get("/api/progress")
def get_progress(
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    return database.get_progress_stats(email)

@app.get("/api/progress/history")
def get_exercise_history(
    exercise: str = Query(...),
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    if not exercise.strip():
        raise HTTPException(status_code=400, detail="Le nom de l'exercice est requis.")
    return database.get_exercise_history(exercise, email)

# --- Parseur & Générateur IA (Groq ou Local) ---

def _apply_days_to_routine(routine: Dict[str, Any], days_list: list) -> Dict[str, Any]:
    days_map = {
        "lundi": "Lundi", "mardi": "Mardi", "mercredi": "Mercredi",
        "jeudi": "Jeudi", "vendredi": "Vendredi", "samedi": "Samedi", "dimanche": "Dimanche"
    }
    for day_obj in days_list:
        dow = (day_obj.get("day_of_week") or "").lower().strip()
        if dow in days_map:
            is_rest = bool(day_obj.get("is_rest", False))
            title = day_obj.get("name") or f"{days_map[dow]} — Entraînement"
            notes = " • ".join(day_obj.get("nutrition_notes", [])) if is_rest else (day_obj.get("tips") or "")

            exs = []
            for idx, ex in enumerate(day_obj.get("exercises", [])):
                w = float(ex.get("starting_weight", 20.0) if ex.get("starting_weight") is not None else 20.0)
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
    return routine

@app.post("/api/ai/parse")
def parse_and_apply_text(
    req: ParseTextRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Veuillez renseigner un texte.")
    
    parsed = groq_service.parse_workout_program(req.text)
    routine = _apply_days_to_routine(database.get_routine(req.email), parsed.get("days", []))
    database.save_routine(routine, req.email)
    return {"status": "success", "routine": routine}

@app.post("/api/ai/generate")
def generate_ai_routine(
    req: GenerateRoutineRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)

    generated = groq_service.generate_workout_routine(prompt=req.prompt or "", preset=req.preset)
    routine = _apply_days_to_routine(database.make_empty_routine(), generated.get("days", []))
    database.save_routine(routine, req.email)
    return {
        "status": "success",
        "program_name": generated.get("name", "Programme IA"),
        "generated_by": generated.get("generated_by", "groq_ai"),
        "routine": routine,
    }

# --- Partage & Export ---

@app.post("/api/share")
def create_share_link(
    req: CreateShareRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    routine = database.get_routine(req.email)
    created = database.create_shared_routine(routine, title=req.title or "Programme GymTrack")
    return {"status": "success", **created}

@app.get("/api/share/{share_id}")
def get_share_link(share_id: str):
    shared = database.get_shared_routine(share_id)
    if not shared:
        raise HTTPException(status_code=404, detail="Lien de partage introuvable ou expiré.")
    return shared

# --- Hydratation (Verre d'eau quotidien) ---

@app.get("/api/water")
def get_water(
    date: Optional[str] = None,
    email: Optional[str] = None,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(email, auth_token)
    return database.get_water_intake(day_str=date, email=email)

@app.put("/api/water")
def update_water(
    req: UpdateWaterRequest,
    authorization: Optional[str] = Header(None),
    token: Optional[str] = None
):
    auth_token = extract_token(authorization, token)
    enforce_access(req.email, auth_token)
    return database.set_water_intake(
        glasses=req.glasses,
        day_str=req.date,
        goal_glasses=req.goal_glasses or 10,
        email=req.email,
    )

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
