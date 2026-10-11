# 🏋️‍♂️ GymTrack - Application de Musculation & Suivi IA

**GymTrack** est une application web moderne (Progressive Web App - PWA) conçue pour la salle de musculation. Elle permet de suivre facilement vos séances, d'ajuster rapidement vos charges et d'importer vos programmes grâce à l'IA Groq.

---

## ✨ Fonctionnalités Principales

### 1. ⚡ Contrôle Facile des Charges (Maintenir sur Plus / Moins)
- **Clic simple** : Ajuste la charge de +0.5 kg ou -0.5 kg.
- **Maintien continu (Long-press)** : Restez appuyé sur `+` ou `-` pour faire défiler rapidement les poids avec accélération automatique.
- **Retour Haptique & Vibrations** : Vibrations discrètes sur mobile à chaque modification de charge.
- **Boutons rapides** : `+2.5kg`, `+5kg`, `+10kg` et calculateur de disques de fonte pour barre olympique de 20 kg.

### 2. 🤖 Import de Programme avec l'IA (Groq)
- Téléversez un simple fichier texte (`.txt`, `.md`) ou collez vos notes d'entraînement.
- L'IA Groq (modèle `llama-3.3-70b-versatile` ou `llama-3.1-8b-instant`) analyse et découpe instantanément le texte en :
  - Nom du programme et nombre de jours
  - Séances (Push, Pull, Legs, etc.)
  - Exercices, groupes musculaires, séries, répétitions, charges de départ et temps de repos.
- Intégration directe dans vos programmes en un clic.
- *Mode hors-ligne / Repli local disponible si aucune clé d'IA n'est configurée.*

### 3. 📱 Optimisé pour Smartphone & PWA
- Conçu en **Mobile-First** avec barre de navigation inférieure.
- **Installable sur l'écran d'accueil** de votre smartphone (Android & iOS) via le navigateur web ("Ajouter à l'écran d'accueil").
- **Accès sur le réseau local (WiFi)** : Détection automatique de votre adresse IP locale pour ouvrir GymTrack directement sur votre téléphone à la salle ou chez vous.
- **QR Code intégré** : Scannez directement l'écran depuis l'application pour l'ouvrir sur mobile.

### 4. 🎨 Thèmes Personnalisables
- **Dark Néon** (Style Gym émeraude & noir profond)
- **Cyber Cyan** (Bleu électrique & high-tech)
- **Crimson Red** (Rouge force & intensité)
- **Mode Lumineux** (Design blanc épuré)

### 5. 🔐 Authentification & Sauvegarde
- Authentification avec **Google** et **Email / Mot de passe**.
- **Mode Invité / Local instantané** : Fonctionne immédiatement sans inscription requise avec base SQLite locale.

### 6. 📈 Suivi des Performances & Records
- Calcul automatique du tonnage total soulevé (en kg).
- Détection des Records Personnels (PR) par exercice.
- Suivi du poids de corps avec graphique d'évolution dans le temps.
- Chronomètre de repos flottant avec bips sonores et alertes haptiques.

---

## 🚀 Démarrage Rapide

### Prérequis
- Python 3.10+ (Python 3.13 / 3.14 déjà détecté sur votre système)

### Lancement en une commande
Dans le terminal du projet :

```bash
python run.py
```

Le serveur démarre et affiche :
- URL Ordinateur : `http://localhost:8000`
- URL Smartphone : `http://192.168.x.x:8000` (accessible sur le même WiFi)

---

## 🔑 Configuration de l'IA Groq (Optionnel mais recommandé)

1. Créez une clé API gratuite sur [console.groq.com](https://console.groq.com).
2. Entrez-la directement dans l'onglet **Paramètres** de l'application GymTrack ou renseignez-la dans le fichier `.env` :
   ```env
   GROQ_API_KEY=votre_cle_gsk_ici
   ```

