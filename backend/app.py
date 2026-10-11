import os
from pathlib import Path
from typing import Dict, Any, Optional
from fastapi import FastAPI, HTTPException, UploadFile, File, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from pydantic import BaseModel

from backend import config, database, groq_service

# Initialisation de la base de données
database.init_db()

app = FastAPI(
    title="GymTrack API",
    description="API de suivi de musculation avec analyse IA Groq",
    version="1.0.0"
)

# CORS pour autoriser l'accès mobile et web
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
    api_key: Optional[str] = None

class SaveGroqKeyRequest(BaseModel):
    api_key: str

class BodyWeightRequest(BaseModel):
    weight_kg: float

# --- Routes API ---

@app.get("/api/health")
def health():
    return {"status": "ok", "app": "GymTrack", "version": "1.0.0"}

@app.get("/api/config")
def get_config():
    return {
        "groq_configured": bool(config.GROQ_API_KEY),
        "groq_model": config.GROQ_MODEL,
        "firebase_ready": True
    }

@app.post("/api/settings/groq-key")
def update_groq_key(req: SaveGroqKeyRequest):
    new_key = req.api_key.strip()
    config.GROQ_API_KEY = new_key
    # Sauvegarder dans .env si possible
    try:
        env_path = config.ENV_PATH
        content = ""
        if env_path.exists():
            content = env_path.read_text(encoding="utf-8")
        if "GROQ_API_KEY=" in content:
            import re
            content = re.sub(r"GROQ_API_KEY=.*", f"GROQ_API_KEY={new_key}", content)
        else:
            content += f"\nGROQ_API_KEY={new_key}\n"
        env_path.write_text(content, encoding="utf-8")
    except Exception as e:
        print(f"[Config] Erreur écriture .env: {e}")
    
    return {"status": "success", "groq_configured": bool(new_key)}

@app.post("/api/ai/parse")
def parse_text(req: ParseTextRequest):
    if not req.text.strip():
        raise HTTPException(status_code=400, detail="Le texte du programme ne peut pas être vide.")
    
    result = groq_service.parse_workout_program(req.text, custom_api_key=req.api_key)
    return result

@app.post("/api/ai/parse-file")
async def parse_file(file: UploadFile = File(...), api_key: Optional[str] = Form(None)):
    try:
        content_bytes = await file.read()
        text_content = content_bytes.decode("utf-8", errors="replace")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Erreur de lecture du fichier: {e}")

    if not text_content.strip():
        raise HTTPException(status_code=400, detail="Le fichier est vide.")

    result = groq_service.parse_workout_program(text_content, custom_api_key=api_key)
    return result

# --- Programmes ---

@app.get("/api/programs")
def list_programs():
    return database.get_programs()

@app.get("/api/programs/{program_id}")
def get_program_by_id(program_id: str):
    prog = database.get_program(program_id)
    if not prog:
        raise HTTPException(status_code=404, detail="Programme introuvable.")
    return prog

@app.post("/api/programs")
def create_program(program: Dict[str, Any]):
    saved = database.save_program(program)
    return saved

@app.delete("/api/programs/{program_id}")
def delete_program(program_id: str):
    success = database.delete_program(program_id)
    if not success:
        raise HTTPException(status_code=404, detail="Programme introuvable.")
    return {"status": "deleted", "id": program_id}

# --- Séances & Workouts ---

@app.get("/api/workouts")
def list_workouts(limit: int = 50):
    return database.get_workouts(limit=limit)

@app.post("/api/workouts")
def save_workout_log(workout: Dict[str, Any]):
    saved = database.save_workout(workout)
    return saved

# --- Statistiques & Progression ---

@app.get("/api/stats")
def get_stats():
    return database.get_stats()

@app.post("/api/bodyweight")
def add_bodyweight(req: BodyWeightRequest):
    if req.weight_kg <= 0 or req.weight_kg > 400:
        raise HTTPException(status_code=400, detail="Poids invalide.")
    return database.record_bodyweight(req.weight_kg)

# --- Frontend Static Files & SPA Routing ---

frontend_path = config.FRONTEND_DIR

if frontend_path.exists():
    app.mount("/static", StaticFiles(directory=str(frontend_path)), name="static")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        # Si le fichier demandé existe dans frontend, le renvoyer
        target = frontend_path / full_path
        if target.is_file():
            return FileResponse(target)
        # Sinon, renvoyer index.html (pour navigation SPA et PWA)
        index_file = frontend_path / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)
        return {"error": "Frontend non trouvé"}
