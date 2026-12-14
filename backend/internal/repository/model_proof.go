package repository

import (
	"context"
	"database/sql"
	"errors"
	"time"

	"demo-site/backend/internal/model"
)

func (s *Store) ModelProofSettings(ctx context.Context) (model.ModelProofSettings, error) {
	var value model.ModelProofSettings
	err := s.DB.QueryRowContext(ctx, "SELECT enabled,version FROM mcp_model_proof_settings WHERE id=1").Scan(&value.Enabled, &value.Version)
	return value, err
}

func (s *Store) UpdateModelProofSettings(ctx context.Context, hash, generation string, enabled bool, version int64, now time.Time) (model.ModelProofSettings, error) {
	var value model.ModelProofSettings
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return value, err
	}
	defer tx.Rollback()
	session, err := loadSession(ctx, tx, hash, now)
	if err != nil {
		return value, err
	}
	if session.Generation != generation {
		return value, model.Failure(409, "session.generation-conflict", "演示空间已变化，请先载入最新数据。")
	}
	err = tx.QueryRowContext(ctx, `UPDATE mcp_model_proof_settings SET version=version+(enabled<>?),enabled=?
		WHERE id=1 AND version=? RETURNING enabled,version`, enabled, enabled, version).Scan(&value.Enabled, &value.Version)
	if errors.Is(err, sql.ErrNoRows) {
		return value, model.Failure(409, "model-proof.conflict", "模型校验设置已变化，请确认最新状态后重试。")
	}
	if err != nil {
		return value, err
	}
	return value, tx.Commit()
}

// The unique insert is the admission point. A subsequent tool failure does
// not undo consumption, and toggling the policy never clears live IDs.
func (s *Store) ConsumeModelProof(ctx context.Context, id string, expires int64) (bool, error) {
	tx, err := s.DB.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if _, err = tx.ExecContext(ctx, "DELETE FROM mcp_model_proof_uses WHERE expires_at<=unixepoch()"); err != nil {
		return false, err
	}
	res, err := tx.ExecContext(ctx, `INSERT INTO mcp_model_proof_uses(jti,expires_at)
		SELECT ?,? WHERE ?>unixepoch() ON CONFLICT(jti) DO NOTHING`, id, expires, expires)
	if err != nil {
		return false, err
	}
	count, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return count == 1, tx.Commit()
}
