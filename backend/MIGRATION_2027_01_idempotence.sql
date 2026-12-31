CREATE TABLE IF NOT EXISTS idempotency_keys (
    id UUID PRIMARY KEY,
    user_id VARCHAR(64) NOT NULL,
    key VARCHAR(100) NOT NULL,
    fingerprint VARCHAR(64) NOT NULL,
    response_status INTEGER NULL,
    response_body TEXT NULL,
    content_type VARCHAR(100) NULL,
    created_at TIMESTAMP NOT NULL,
    CONSTRAINT uq_idempotency_user_key UNIQUE (user_id, key)
);