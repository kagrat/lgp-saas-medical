#!/usr/bin/env python3
"""
Sauvegarde logique de la base (pg_dump) avec conservation de 30 jours.

Usage (depuis backend/):
    python scripts/backup.py [--dir sauvegardes] [--keep-days 30]

- Lit DATABASE_URL dans l'environnement (jamais passe en argument visible dans `ps`:
  le mot de passe est transmis via PGPASSWORD).
- Cree  <dir>/speedsante-AAAAMMJJ-HHMMSS.dump  (format custom, compresse), puis verifie
  qu'il est lisible (pg_restore --list) AVANT de supprimer les anciennes copies.
- Supprime les sauvegardes de plus de --keep-days jours (defaut 30), uniquement celles
  qui portent le prefixe "speedsante-" et l'extension ".dump".
- Code de sortie 0 = sauvegarde saine; autre = echec (a surveiller dans la tache planifiee).

A lancer depuis un poste ou serveur DISTINCT de Railway (copie hors plateforme), disque chiffre
(BitLocker) recommande: la sauvegarde contient des donnees de sante.
"""
import argparse
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime
from pathlib import Path
from urllib.parse import unquote, urlparse


def parse_url(url: str) -> dict:
    u = urlparse(url.replace("postgresql+pg8000://", "postgresql://").replace("postgres://", "postgresql://"))
    return {"host": u.hostname, "port": str(u.port or 5432), "user": unquote(u.username or ""),
            "password": unquote(u.password or ""), "db": (u.path or "/").lstrip("/")}


def pg_env(c: dict) -> dict:
    return {**os.environ, "PGPASSWORD": c["password"]}


def run(cmd, c, **kw):
    return subprocess.run(cmd, env=pg_env(c), capture_output=True, text=True, **kw)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default="sauvegardes")
    ap.add_argument("--keep-days", type=int, default=30)
    a = ap.parse_args()
    url = os.environ.get("DATABASE_URL")
    if not url:
        print("DATABASE_URL absente.", file=sys.stderr)
        return 2
    if not shutil.which("pg_dump") or not shutil.which("pg_restore"):
        print("pg_dump / pg_restore introuvables (installer PostgreSQL client et l'ajouter au PATH).", file=sys.stderr)
        return 2
    c = parse_url(url)
    out_dir = Path(a.dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"speedsante-{datetime.now():%Y%m%d-%H%M%S}.dump"
    t0 = time.time()
    r = run(["pg_dump", "-h", c["host"], "-p", c["port"], "-U", c["user"], "-d", c["db"],
             "-Fc", "--no-owner", "--no-privileges", "-f", str(target)], c)
    if r.returncode != 0:
        target.unlink(missing_ok=True)
        print("Echec pg_dump:", r.stderr.strip()[-500:], file=sys.stderr)
        return 1
    check = run(["pg_restore", "--list", str(target)], c)
    if check.returncode != 0 or target.stat().st_size < 1024:
        target.unlink(missing_ok=True)
        print("Sauvegarde illisible, supprimee.", file=sys.stderr)
        return 1
    print(f"OK {target.name}  {target.stat().st_size / 1024:.0f} Ko  en {time.time() - t0:.1f} s")

    limit = time.time() - a.keep_days * 86400
    removed = 0
    for f in out_dir.glob("speedsante-*.dump"):
        if f != target and f.stat().st_mtime < limit:
            f.unlink()
            removed += 1
    print(f"{removed} ancienne(s) sauvegarde(s) de plus de {a.keep_days} jours supprimee(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main())
