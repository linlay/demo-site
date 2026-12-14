CREATE TABLE mcp_model_proof_settings (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    enabled INTEGER NOT NULL CHECK (enabled IN (0, 1)),
    version INTEGER NOT NULL CHECK (version > 0)
);
INSERT INTO mcp_model_proof_settings VALUES (1, 0, 1);

CREATE TABLE mcp_model_proof_uses (
    jti TEXT PRIMARY KEY NOT NULL,
    expires_at INTEGER NOT NULL
);
CREATE INDEX mcp_model_proof_expiry ON mcp_model_proof_uses(expires_at);
