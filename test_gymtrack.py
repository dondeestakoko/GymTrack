import sys
import json
from backend import database, groq_service

# Configuration stdout pour Windows
if sys.platform == "win32":
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

print("=== TESTS GYMTRACK : SYNCHRO MULTI-JOURS & AUTHENTIFICATION SÉCURISÉE ===")

# 1. Initialisation de la BDD
database.init_db()

# 2. Test Synchronisation Multi-Jours d'un même exercice
# 'Tirage horizontal' est présent à la fois le Mercredi et le Samedi
routine = database.get_routine()
mer_tirage = next((e for e in routine["mercredi"]["exercises"] if "tirage horizontal" in e["name"].lower()), None)
sam_tirage = next((e for e in routine["samedi"]["exercises"] if "tirage horizontal" in e["name"].lower()), None)

assert mer_tirage is not None and sam_tirage is not None, "Tirage horizontal doit exister le mercredi et le samedi"
init_w = mer_tirage["weight"]
new_w = init_w + 5.0 # Ex: passer de 55kg à 60kg

res = database.update_exercise_weight("mercredi", mer_tirage["id"], new_w)
assert res["status"] == "success", "Echec mise a jour"
assert "mercredi" in res["synced_days"] and "samedi" in res["synced_days"], "Les deux jours doivent etre synchronises"

# Recharger la routine et verifier que le Samedi a aussi pris la nouvelle charge
updated_routine = database.get_routine()
updated_sam_tirage = next((e for e in updated_routine["samedi"]["exercises"] if "tirage horizontal" in e["name"].lower()), None)
assert updated_sam_tirage["weight"] == new_w, f"Samedi aurait du passer a {new_w}kg mais vaut {updated_sam_tirage['weight']}kg"
print(f"[TEST 1 PASSE] Synchronisation multi-jours reussie ! Tirage horizontal est passe a {new_w}kg le Mercredi ET le Samedi.")

# 3. Test de Securite & Authentification
test_email = "alex.muscu@gmail.com"
test_pass = "secret1234"

# Inscription
try:
    user = database.create_user(test_email, test_pass)
    user_id = user["id"]
except ValueError:
    # Deja cree dans un test precedent
    user_row = database.authenticate_user(test_email, test_pass)
    user_id = user_row["id"]

assert user_id is not None, "Utilisateur doit etre cree"
print(f"[TEST 2.1 PASSE] Utilisateur cree et protege par mot de passe : {test_email}")

# Connexion avec bon mot de passe
auth_success = database.authenticate_user(test_email, test_pass)
assert auth_success is not None, "La connexion avec le bon mot de passe doit reussir"
token = database.create_session(user_id, test_email)
assert token is not None, "Token de session genere"
print("[TEST 2.2 PASSE] Connexion reussie avec le bon mot de passe. Token de session actif.")

# Connexion avec mauvais mot de passe
auth_fail = database.authenticate_user(test_email, "mauvaismdp")
assert auth_fail is None, "La connexion avec un mauvais mot de passe doit echouer"
print("[TEST 2.3 PASSE] Tentative avec mauvais mot de passe bloquee avec succes.")

# Protection d'acces : verification du token
assert database.can_access_user_data(test_email, token) is True, "Le proprietaire avec token valide doit avoir acces"
assert database.can_access_user_data(test_email, "token_invalide") is False, "Un tiers sans token valide ne doit PAS avoir acces"
assert database.can_access_user_data(test_email, None) is False, "L'acces anonyme a un compte protege ne doit PAS etre autorise"
print("[TEST 2.4 PASSE] Protection des donnees validee : aucun tiers ne peut acceder aux seances d'autrui sans mot de passe !")

# 4. Test du Graphique pour l'utilisateur authentifie
hist = database.get_exercise_history("Tirage horizontal", email=test_email)
assert hist["current_weight"] > 0, "Historique valide"
print(f"[TEST 3 PASSE] Historique graphique operationnel ({len(hist['history'])} points).")

# 5. Parseur IA
test_text = "Mardi : Pectoraux\n- Developpe couche : 4x8 70kg"
parsed = groq_service.parse_workout_program(test_text)
assert "days" in parsed and len(parsed["days"]) > 0
print("[TEST 4 PASSE] Parseur IA operationnel.")

# 6. Modification d'un exercice existant (nom, series, reps, poids, jour)
added = database.add_exercise("mardi", "Dips test", 3, "10", 10.0, email=test_email)
ex_id = added["exercise"]["id"]
upd = database.update_exercise(
    "mardi", ex_id, "Dips lestes", 5, "6-8", 20.0, new_day="samedi", email=test_email
)
assert upd["status"] == "success", "Modification echouee"
assert upd["exercise"]["name"] == "Dips lestes"
assert upd["exercise"]["sets"] == 5
assert upd["exercise"]["reps"] == "6-8"
assert upd["exercise"]["weight"] == 20.0
assert upd["day"] == "samedi"
r_check = database.get_routine(test_email)
assert any(e["id"] == ex_id and e["name"] == "Dips lestes" for e in r_check["samedi"]["exercises"])
assert not any(e["id"] == ex_id for e in r_check["mardi"]["exercises"])
database.delete_exercise("samedi", ex_id, email=test_email)
print("[TEST 5 PASSE] Modification d'exercice (nom, series, reps, poids, changement de jour) validee !")

# 7. Nouveau compte utilisateur -> Routine vide + Generation IA
import uuid
brand_new_email = f"nouveau_{uuid.uuid4().hex[:6]}@gmail.com"
database.create_user(brand_new_email, "pass1234")
empty_r = database.get_routine(brand_new_email)
total_exs = sum(len(d.get("exercises", [])) for d in empty_r.values())
assert total_exs == 0, f"Un nouvel utilisateur doit demarrer avec 0 exercices, trouve {total_exs}"

gen_ppl = groq_service.generate_workout_routine(preset="ppl")
assert "days" in gen_ppl and len(gen_ppl["days"]) == 7, "Le generateur IA doit produire 7 jours"
gen_fb = groq_service.generate_workout_routine(preset="fullbody")
assert "days" in gen_fb and len(gen_fb["days"]) == 7
print("[TEST 6 PASSE] Nouvel utilisateur demarre vide (0 exercices) et le generateur IA (PPL / Full Body) fonctionne !")

# 8. Partage par lien & Hydratation (verre d'eau)
shared = database.create_shared_routine(routine, title="Routine Test Partage")
assert "share_id" in shared and len(shared["share_id"]) >= 6
fetched_share = database.get_shared_routine(shared["share_id"])
assert fetched_share is not None and fetched_share["title"] == "Routine Test Partage"
assert "mardi" in fetched_share["routine"]

w0 = database.get_water_intake("2026-12-03", email=brand_new_email)
assert w0["glasses"] == 0
w1 = database.set_water_intake(4, day_str="2026-12-03", email=brand_new_email)
assert w1["glasses"] == 4 and w1["ml"] == 1000
w_check = database.get_water_intake("2026-12-03", email=brand_new_email)
assert w_check["glasses"] == 4
print(f"[TEST 7 PASSE] Lien de partage ({shared['share_id']}) et suivi hydratation (4 verres = 1000ml) valides !")

print("\n>>> TOUS LES TESTS SONT VALIDES A 100% ! <<<")
