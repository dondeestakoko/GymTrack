import json
import re
from typing import Dict, Any, Optional
from groq import Groq
from backend import config

SYSTEM_PROMPT = """Tu es un coach sportif expert et un spécialiste de l'entraînement en musculation et de la nutrition.
Ta mission est d'analyser le texte de programme d'entraînement fourni (qui peut contenir des jours de la semaine, des séances d'entraînement, des supersets, des jours de repos/jeûne et des conseils nutritionnels) et de le convertir en un programme structuré au format JSON strict.

Règles d'analyse :
1. "name": Titre du programme (ex: "Planning Hebdomadaire - Musculation & Jeûne").
2. "days": Tu DOIS OBLIGATOIREMENT EXTRAIRE TOUS LES JOURS mentionnés dans le texte, du Lundi au Dimanche sans exception ! Il doit y avoir un objet pour CHAQUE jour présent dans le texte (Lundi, Mardi, Mercredi, Jeudi, Vendredi, Samedi, Dimanche).
   Chaque élément de "days" contient :
   - "name": Titre complet du jour (ex: "Mardi — Pectoraux + Épaules + Triceps" ou "Lundi — Repos + Jeûne").
   - "day_of_week": L'un des 7 jours en minuscules obligatoirement : "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche".
   - "is_rest": true s'il s'agit d'un jour de repos ou jeûne sans musculation, false sinon.
   - "focus": Groupe ou objectif principal (ex: "Pectoraux / Épaules / Triceps", "Jambes", "Récupération & Jeûne").
   - "schedule_time": Heure indiquée si présente (ex: "12h"), ou "".
   - "nutrition_notes": Liste de chaînes pour les repas, collations, compléments (ex: ["Avant le jeûne : 3 œufs, 100g pain...", "Après séance : 30g whey, 5g créatine"]).
   - "tips": Conseils spécifiques ou consignes de récupération/tempo.
   - "exercises": Liste des exercices (vide si is_rest est true).
     Pour chaque exercice :
     * "name": Nom clair de l'exercice (ex: "Développé couché", "Triceps poulie").
     * "muscle_group": "Poitrine", "Dos", "Jambes", "Épaules", "Bras", "Abdos", "Full Body", "Cardio".
     * "sets": Nombre de séries ou de tours (entier, ex: 4).
     * "reps": Répétitions sous forme de chaîne (ex: "6-8", "10-12", "presque à l'échec").
     * "starting_weight": Poids suggéré en kg (ex: 60.0 pour barre, 20.0 pour haltères, 0.0 pour pdc).
     * "rest_seconds": Temps de repos en secondes (ex: 60 ou 90).
     * "is_superset": true si l'exercice fait partie d'un superset / circuit, false sinon.
     * "superset_label": Nom du superset si applicable (ex: "SUPERSET TRICEPS A (3 tours)") ou "".
     * "notes": Instructions particulières (ex: "Priorité à la qualité de contraction", "Dernier superset pour le pump").

Réponds UNIQUEMENT avec l'objet JSON valide, sans texte additionnel, sans explications.
"""

def normalize_day_of_week(text: str) -> str:
    lower = text.lower()
    days = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"]
    for d in days:
        if d in lower:
            return d
    return "lundi"

def parse_with_local_fallback(text: str) -> Dict[str, Any]:
    """Parseur heuristique local capable de détecter jours, repos, jeûne, exercices et supersets."""
    lines = [line.strip() for line in text.strip().splitlines() if line.strip()]
    
    program_name = "Mon Programme Semaine & Musculation"
    days = []
    
    day_regex = re.compile(r"^(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|jour\s*\d+|day\s*\d+)", re.IGNORECASE)
    muscle_map = {
        "bench": "Poitrine", "couché": "Poitrine", "pec": "Poitrine", "incliné": "Poitrine", "écarté": "Poitrine", "dips": "Poitrine",
        "squat": "Jambes", "presse": "Jambes", "leg": "Jambes", "fente": "Jambes", "mollet": "Jambes", "ischio": "Jambes", "thrust": "Jambes", "hack": "Jambes",
        "tirage": "Dos", "rowing": "Dos", "traction": "Dos", "dos": "Dos", "soulevé": "Dos", "deadlift": "Dos", "face pull": "Épaules",
        "militaire": "Épaules", "élévation": "Épaules", "épaule": "Épaules", "delto": "Épaules",
        "curl": "Bras", "biceps": "Bras", "triceps": "Bras", "extension": "Bras", "pompes serrées": "Bras",
        "abdo": "Abdos", "crunch": "Abdos", "relevé": "Abdos"
    }

    current_day = None
    current_superset = ""
    current_rounds = 3

    for line in lines:
        if line.startswith("⸻") or line.startswith("---") or line.startswith("==="):
            continue

        clean_line = re.sub(r"^[🔴🔵🟢🟩🟧🟪🌙🔥💥🧪➡️•\*\-]+\s*", "", line).strip()

        # Détection d'un nouveau jour
        if day_regex.search(clean_line) or day_regex.search(line):
            if current_day:
                days.append(current_day)
            
            day_name = line.strip("⸻").strip()
            dow = normalize_day_of_week(day_name)
            is_rest = bool(re.search(r"repos|jeûne|recup|récup", day_name, re.IGNORECASE))

            current_day = {
                "name": day_name,
                "day_of_week": dow,
                "is_rest": is_rest,
                "focus": "Récupération" if is_rest else "Musculation",
                "schedule_time": "12h" if not is_rest else "",
                "nutrition_notes": [],
                "tips": "",
                "exercises": []
            }
            current_superset = ""
            continue

        if not current_day:
            current_day = {
                "name": "Lundi — Programme",
                "day_of_week": "lundi",
                "is_rest": False,
                "focus": "Général",
                "schedule_time": "",
                "nutrition_notes": [],
                "tips": "",
                "exercises": []
            }

        # Détection Superset
        superset_match = re.search(r"(?:SUPERSET|CIRCUIT)\s*([A-Z0-9\s]+)?(?:\s*—\s*(\d+)\s*tours)?", line, re.IGNORECASE)
        if superset_match:
            label = superset_match.group(1) or "SUPERSET"
            current_rounds = int(superset_match.group(2)) if superset_match.group(2) else 3
            current_superset = f"SUPERSET {label.strip()} ({current_rounds} tours)"
            continue

        # Détection Finisher
        if "finisher" in line.lower():
            current_superset = "FINISHER OPTIONNEL (2 tours)"
            current_rounds = 2
            continue

        # Détection nutrition / repas / créatine / whey
        nutrition_keywords = ["œuf", "oeuf", "pain", "fromage blanc", "banane", "dattes", "poulet", "riz", "huile", "flocons", "créatine", "whey", "jeûne", "repas", "noix"]
        if any(kw in line.lower() for kw in nutrition_keywords) or re.search(r"\d+h\d*|\d+\s*g\b", line, re.IGNORECASE):
            current_day["nutrition_notes"].append(line)
            continue

        if "repos :" in line.lower() or "repos 60" in line.lower() or "repos 45" in line.lower():
            continue

        # Extraction d'exercice
        ex_line = re.sub(r"^[\d\.\-\*•]+\s*", "", clean_line).strip()
        if not ex_line or len(ex_line) < 3 or ex_line.lower().startswith("pas de") or ex_line.lower().startswith("ici,"):
            if "priorité" in ex_line.lower() or "pump" in ex_line.lower() or "récupérer" in ex_line.lower():
                current_day["tips"] = ex_line
            continue

        # Parsing séries et répétitions
        sets = current_rounds if current_superset else 3
        reps = "10-12"
        weight = 20.0

        match_sr = re.search(r"(\d+)\s*(?:×|x|séries?)\s*(\d+(?:–|-|—)?\d*|presque à l’échec|max)", ex_line, re.IGNORECASE)
        if match_sr:
            sets = int(match_sr.group(1))
            reps = match_sr.group(2).replace("–", "-").replace("—", "-")
            ex_name = ex_line[:match_sr.start()].strip()
        else:
            match_just_reps = re.search(r"(\d+(?:–|-|—)\d+|presque à l’échec)", ex_line, re.IGNORECASE)
            if match_just_reps:
                reps = match_just_reps.group(1).replace("–", "-").replace("—", "-")
                ex_name = ex_line[:match_just_reps.start()].strip()
            else:
                ex_name = ex_line

        ex_name = ex_name.strip("—-: ")
        if not ex_name or len(ex_name) < 3:
            continue

        # Groupe musculaire
        muscle = "Full Body"
        lower_name = ex_name.lower()
        for kw, m in muscle_map.items():
            if kw in lower_name:
                muscle = m
                break

        current_day["exercises"].append({
            "name": ex_name.capitalize(),
            "muscle_group": muscle,
            "sets": sets,
            "reps": reps,
            "starting_weight": weight,
            "rest_seconds": 60 if current_superset else 90,
            "is_superset": bool(current_superset),
            "superset_label": current_superset,
            "notes": ""
        })

    if current_day:
        days.append(current_day)

    return {
        "name": program_name,
        "description": "Programme hebdomadaire complet structuré par jour de la semaine.",
        "target_days_per_week": len([d for d in days if not d.get("is_rest")]),
        "days": days,
        "parsed_by": "local_fallback"
    }

def parse_workout_program(text: str, custom_api_key: Optional[str] = None) -> Dict[str, Any]:
    """Analyse le programme avec le modèle Groq (llama-3.1-8b-instant) ou repli local."""
    api_key = (custom_api_key or config.GROQ_API_KEY or "").strip()
    
    if not api_key:
        print("[GroqService] Aucune clé Groq configurée. Utilisation du parseur local.")
        return parse_with_local_fallback(text)

    try:
        client = Groq(api_key=api_key)
        # Modèle rapide et léger spécifié par l'utilisateur
        model = config.GROQ_MODEL or "llama-3.1-8b-instant"
        print(f"[GroqService] Analyse avec le modèle léger : {model}")
        
        chat_completion = client.chat.completions.create(
            model=model,
            messages=[
                {"role": "system", "content": SYSTEM_PROMPT},
                {"role": "user", "content": f"Voici le programme d'entraînement et planning à analyser et structurer :\n\n{text}"}
            ],
            temperature=0.1,
            max_tokens=6000,
            response_format={"type": "json_object"}
        )

        raw_content = chat_completion.choices[0].message.content
        data = json.loads(raw_content)
        data["parsed_by"] = "groq_ai"
        data["model_used"] = model

        # Valider et normaliser day_of_week
        for idx, day in enumerate(data.get("days", [])):
            if "day_of_week" not in day or not day["day_of_week"]:
                day["day_of_week"] = normalize_day_of_week(day.get("name", ""))

        return data

    except Exception as e:
        print(f"[GroqService] Erreur lors de l'appel à Groq: {e}. Basculement sur parseur local.")
        fallback = parse_with_local_fallback(text)
        fallback["groq_error"] = str(e)
        return fallback
