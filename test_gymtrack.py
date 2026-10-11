import sys
import json
from backend import database, groq_service

# Configuration stdout pour Windows
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

print("=== DEBUT DES TESTS GYMTRACK (3 FONCTIONNALITES) ===")

# 1. Initialisation de la BDD et Routine hebdomadaire (Lundi -> Dimanche)
database.init_db()
routine = database.get_routine()
assert "lundi" in routine and "mardi" in routine and "dimanche" in routine, "Les 7 jours de la semaine doivent exister"
assert len(routine["mardi"]["exercises"]) >= 5, "Mardi doit contenir les exercices pectoraux/épaules/triceps"
print(f"[TEST 1 PASSE] Routine 7 jours initialisee. Mardi a {len(routine['mardi']['exercises'])} exercices.")

# 2. Test du Suivi et Ajustement des Charges (Poids)
# Modifier le poids du premier exercice du mardi (Développé couché)
ex_target = routine["mardi"]["exercises"][0]
initial_w = ex_target["weight"]
new_w = initial_w + 2.5
res = database.update_exercise_weight("mardi", ex_target["id"], new_w)
assert res["status"] == "success", "La mise a jour du poids a echoue"
assert res["exercise"]["weight"] == new_w, f"Poids attendu {new_w}, obtenu {res['exercise']['weight']}"
print(f"[TEST 2 PASSE] Poids mis a jour : {ex_target['name']} passe de {initial_w}kg a {new_w}kg (+2.5kg)")

# 3. Test de l'Ajout et de la Suppression manuelle
add_res = database.add_exercise("mercredi", "Tractions lestees", 4, "8-10", 15.0)
assert add_res["status"] == "success", "Echec ajout manuel"
new_id = add_res["exercise"]["id"]
print(f"[TEST 3.1 PASSE] Exercice ajoute avec succes : {add_res['exercise']['name']} ({new_id})")

del_res = database.delete_exercise("mercredi", new_id)
assert del_res["status"] == "success", "Echec suppression"
print("[TEST 3.2 PASSE] Exercice supprime avec succes")

# 4. Test des statistiques de progression
prog = database.get_progress_stats()
assert prog["total_exercises"] > 0, "Doit comporter des exercices suivis"
print(f"[TEST 4 PASSE] Progression calculee : {prog['total_exercises']} exercices suivis, charge totale {prog['total_tracked_weight']}kg")

# 5. Test de l'analyseur IA (texte vers programme)
test_text = """
Mardi : Pectoraux
- Developpe couche : 4x8 75kg
- Ecartes poulie : 3x12 14kg
"""
parsed = groq_service.parse_workout_program(test_text)
assert "days" in parsed and len(parsed["days"]) > 0, "Le parseur doit reconnaitre au moins 1 jour"
print(f"[TEST 5 PASSE] Parseur IA operationnel : {len(parsed['days'])} jour(s) detecte(s)")

print("\n>>> TOUS LES TESTS SONT VALIDES A 100% ! <<<")
