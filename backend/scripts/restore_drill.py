#!/usr/bin/env python3
"""
Exercice de restauration chronometre (objectif du cahier des charges: restauration <= 4 h).

Usage (depuis backend/):
    python scripts/restore_drill.py --dump sauvegardes/speedsante-XXXX.dump \
        --target-url postgresql://user:motdepasse@hote:5432/postgres [--compare-url $DATABASE_URL]

- Restaure la sauvegarde dans une base TEMPORAIRE "speedsante_drill_AAAAMMJJHHMMSS"
  creee sur --target-url (jamais dans la base de production), compte les lignes de chaque
  table, compare avec la base source si --compare-url est fourni, puis supprime la base
  temporaire.
- Affiche la duree et "CONFORME" si elle est inferieure a 4 h ET si toutes les tables sont
  restaurees avec les memes effectifs.
- Pour une VRAIE reprise apres sinistre, la meme commande pg_restore est utilisee vers la
  nouvelle base (voir docs/EXPLOITATION.md, section 7).
"""
import argparse
import os
import subprocess
import sys
import time
from datetime import datetime

from backup import parse_url, pg_env  # meme dossier

OBJECTIF_SECONDES = 4 * 3600


def psql(c, db, sql):
    r = subprocess.run(["psql", "-h", c["host"], "-p", c["port"], "-U", c["user"], "-d", db, "-At", "-c", sql],
                       env=pg_env(c), capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip()[-400:])
    return r.stdout


def counts(c, db):
    tables = [t for t in psql(c, db, "select tablename from pg_tables where schemaname='public' order by 1").split() if t]
    return {t: int(psql(c, db, f'select count(*) from "{t}"').strip()) for t in tables}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dump", required=True)
    ap.add_argument("--target-url", required=True)
    ap.add_argument("--compare-url")
    a = ap.parse_args()
    t = parse_url(a.target_url)
    name = f"speedsante_drill_{datetime.now():%Y%m%d%H%M%S}"
    t0 = time.time()
    psql(t, t["db"] or "postgres", f'create database "{name}"')
    ok = False
    try:
        r = subprocess.run(["pg_restore", "-h", t["host"], "-p", t["port"], "-U", t["user"], "-d", name,
                            "--no-owner", "--no-privileges", "--exit-on-error", a.dump],
                           env=pg_env(t), capture_output=True, text=True)
        if r.returncode != 0:
            print("Echec pg_restore:", r.stderr.strip()[-500:], file=sys.stderr)
            return 1
        restored = counts(t, name)
        elapsed = time.time() - t0
        print(f"Restauration terminee en {elapsed:.1f} s ({len(restored)} tables, {sum(restored.values())} lignes).")
        diffs = []
        if a.compare_url:
            s = parse_url(a.compare_url)
            source = counts(s, s["db"])
            diffs = [f"{k}: source={source.get(k)} restaure={restored.get(k)}" for k in source if source.get(k) != restored.get(k)]
            print("Ecarts avec la base source:" if diffs else "Aucun ecart avec la base source.")
            for d in diffs:
                print("  ", d)
        ok = not diffs and elapsed <= OBJECTIF_SECONDES and bool(restored)
        print("CONFORME (objectif 4 h)" if ok else "NON CONFORME")
        return 0 if ok else 1
    finally:
        psql(t, t["db"] or "postgres", f'drop database if exists "{name}"')


if __name__ == "__main__":
    sys.exit(main())
