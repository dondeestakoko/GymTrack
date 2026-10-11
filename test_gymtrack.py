import sys
import json
from backend import database, groq_service

# Configuration stdout pour Windows
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

print("=== DEBUT DES TESTS GYMTRACK (GMAIL SYNC & GRAPHIQUE SUIVI) ===")

# 1. Initialisation de la BDD et Routine hebdomadaire
database.init_db()
routine = database.get_routine()
assert "lundi" in routine and "mardi" in routine and "dimanche" in routine, "Les 7 jours de la semaine doivent exister"
print(f"[TEST 1 PASSE] Routine 7 jours initialisee. Mardi a {len(routine['mardi']['exercises'])} exercices.")

# 2. Test Isolation et Synchronisation Gmail multi-plateformes
test_email = "testuser@gmail.com"
user_routine = database.get_routine(test_email)
assert "mardi" in user_routine, "La routine personnalisee de l'utilisateur Gmail doit etre initialisee"
print(f"[TEST 2.1 PASSE] Routine chargee pour le compte Gmail : {test_email}")

# Modifier le poids pour cet utilisateur Gmail
ex_target = user_routine["mardi"]["exercises"][0]
initial_w = ex_target["weight"]
new_w = initial_w + 5.0
res = database.update_exercise_weight("mardi", ex_target["id"], new_w, email=test_email)
assert res["status"] == "success", "La mise a jour du poids avec email a echoue"
assert res["exercise"]["weight"] == new_w, f"Poids attendu {new_w}, obtenu {res['exercise']['weight']}"
print(f"[TEST 2.2 PASSE] Poids mis a jour pour {test_email} : {ex_target['name']} passe de {initial_w}kg a {new_w}kg (+5kg)")

# 3. Test de l'Historique d'Exercice pour le Graphique de Suivi
hist = database.get_exercise_history(ex_target["name"], email=test_email)
assert hist["exercise_name"] == ex_target["name"], "Nom d'exercice incorrect dans l'historique"
assert hist["current_weight"] == new_w, "Poids actuel incorrect"
assert len(hist["history"]) >= 1, "L'historique doit comporter au moins 1 point pour le graphique"
print(f"[TEST 3 PASSE] Donnees du graphique validees pour '{hist['exercise_name']}' : {len(hist['history'])} points de donnees (diff = +{hist['diff']}kg)")

# 4. Test d'Ajout et Suppression avec email
add_res = database.add_exercise("vendredi", "Fentes arriere", 3, "10-12", 20.0, email=test_email)
assert add_res["status"] == "success", "Echec ajout d'exercice pour utilisateur"
new_id = add_res["exercise"]["id"]
print(f"[TEST 4.1 PASSE] Exercice ajoute pour {test_email} : {add_res['exercise']['name']}")

del_res = database.delete_exercise("vendredi", new_id, email=test_email)
assert del_res["status"] == "success", "Echec suppression pour utilisateur"
print(f"[TEST 4.2 PASSE] Exercice supprime pour {test_email}")

# 5. Test du parseur IA avec email
test_text = """
Mardi : Pectoraux
- Developpe couche : 4x8 80kg
- Ecartes poulie : 3x12 15kg
"""
parsed = groq_service.parse_workout_program(test_text)
assert "days" in parsed and len(parsed["days"]) > 0, "Le parseur doit detecter les jours"
print(f"[TEST 5 PASSE] Parseur IA operationnel : {len(parsed['days'])} jour(s) detecte(s)")

print("\n>>> TOUS LES TESTS SONT VALIDES A 100% ! <<<")
