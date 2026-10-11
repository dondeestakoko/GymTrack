import json
from backend import database, groq_service

# 1. Test database initialization and default programs
database.init_db()
progs = database.get_programs()
assert len(progs) >= 1, "Default program missing"
print(f"[TEST 1 PASSED] {len(progs)} program(s) in database. Top program: {progs[0]['name']}")

# 2. Test local parse fallback with French fitness text
sample_txt = """
Séance Pecs & Bras :
- Développé couché : 4x10 @ 80kg
- Dips au poids du corps : 3x12 0kg
- Barre front triceps : 3x12 @ 28kg
"""
parsed = groq_service.parse_workout_program(sample_txt)
assert "days" in parsed and len(parsed["days"]) > 0, "Parsing failed"
exs = parsed["days"][0]["exercises"]
assert len(exs) == 3, f"Expected 3 exercises, got {len(exs)}"
print(f"[TEST 2 PASSED] Program parsed successfully: {parsed['name']}, {len(exs)} exercises detected.")
for e in exs:
    print(f"   -> {e['name']}: {e['sets']}x{e['reps']} @ {e['starting_weight']}kg ({e['muscle_group']})")

# 3. Test workout logging and tonnage calculations
dummy_workout = {
    "program_id": progs[0]["id"],
    "program_name": progs[0]["name"],
    "day_name": "Jour 1 : Push",
    "exercises": [
        {
            "name": "Développé couché à la barre",
            "muscle_group": "Poitrine",
            "sets": [
                {"set_num": 1, "weight": 80.0, "actual_reps": 10, "completed": True},
                {"set_num": 2, "weight": 80.0, "actual_reps": 8, "completed": True}
            ]
        }
    ]
}
saved_w = database.save_workout(dummy_workout)
expected_vol = 80.0 * 10 + 80.0 * 8
assert saved_w["total_volume_kg"] == expected_vol, f"Volume mismatch: {saved_w['total_volume_kg']}"
print(f"[TEST 3 PASSED] Workout saved with volume {saved_w['total_volume_kg']} kg")

# 4. Test stats
stats = database.get_stats()
assert stats["total_workouts"] >= 1
assert len(stats["personal_records"]) >= 1
print(f"[TEST 4 PASSED] Stats computed: {stats['total_workouts']} workout(s), {stats['total_volume_kg']} total kg lifted. Top PR: {stats['personal_records'][0]}")

print("\n>>> ALL TESTS PASSED WITH 100% SUCCESS! <<<")

