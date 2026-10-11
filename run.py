import socket
import sys
import uvicorn
from backend import config

# Ensure UTF-8 output on Windows consoles
if hasattr(sys.stdout, "reconfigure"):
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except Exception:
        pass

def get_local_ip():
    """Détecte l'adresse IP locale de la machine sur le réseau WiFi/LAN."""
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("8.8.8.8", 80))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except Exception:
        return "127.0.0.1"

def print_banner(local_ip, port):
    border = "=" * 65
    print(border)
    print("   [GYMTRACK] - SUIVI FITNESS & CHARGES (IA GROQ)")
    print(border)
    print(f"  * Acces Ordinateur (Local)  : http://localhost:{port}")
    print(f"  * Acces Smartphone (WiFi)   : http://{local_ip}:{port}")
    print(border)
    print("  * ASTUCE MOBILE (PWA) :")
    print("    Ouvrez l'adresse WiFi sur Safari (iOS) ou Chrome (Android)")
    print("    et appuyez sur 'Ajouter a l'ecran d'accueil' pour avoir l'application")
    print("    en plein ecran avec les vibrations haptiques !")
    print(border)
    if config.GROQ_API_KEY:
        print("  * IA Groq : Activee (Cle configuree)")
    else:
        print("  * IA Groq : Mode repli actif (Ajoutez votre cle dans Parametres)")
    print(border)
    print("  Appuyez sur Ctrl+C pour arreter le serveur.")
    print(border)

if __name__ == "__main__":
    ip = get_local_ip()
    port = config.PORT or 8000
    print_banner(ip, port)
    uvicorn.run("backend.app:app", host=config.HOST or "0.0.0.0", port=port, reload=False)

