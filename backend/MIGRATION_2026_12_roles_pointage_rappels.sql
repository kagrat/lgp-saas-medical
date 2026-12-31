-- SpeedSante+ : roles supplementaires, pointage du personnel, rappel RDV 24 h.
-- IDEMPOTENT : peut etre execute plusieurs fois sans risque.
-- A executer dans Railway > Postgres > Database > Query, UNE FOIS, AVANT/APRES le deploiement.
-- IMPORTANT : executer le bloc 1 SEUL (Run), puis le bloc 2 ensuite (une valeur d'enum
-- ajoutee ne peut pas etre utilisee dans la meme transaction).

-- ===== BLOC 1 : nouveaux roles =====
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'DEPARTMENT_HEAD';
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'MIDWIFE';
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'ANESTHETIST';
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'PHYSIOTHERAPIST';
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'RADIOLOGIST';
ALTER TYPE userrole ADD VALUE IF NOT EXISTS 'MAINTENANCE_AGENT';

-- ===== BLOC 2 : colonne + table =====
ALTER TABLE appointments ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMP NULL;

CREATE TABLE IF NOT EXISTS attendance_records (
    id UUID PRIMARY KEY,
    establishment_id UUID NOT NULL REFERENCES establishments(id),
    user_id UUID NOT NULL REFERENCES users(id),
    clock_in TIMESTAMP NOT NULL,
    clock_out TIMESTAMP NULL,
    note VARCHAR(300) NULL
);
CREATE INDEX IF NOT EXISTS ix_attendance_user_clock_in ON attendance_records (user_id, clock_in);
