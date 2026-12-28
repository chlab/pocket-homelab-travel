package store

import "context"

type Branch struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Start    string `json:"start_date"`
	End      string `json:"end_date"`
	Notes    string `json:"notes"`
	Revision int    `json:"revision"`
}

func (s *Store) Branches(ctx context.Context, trip int64) ([]Branch, error) {
	rows, err := s.DB.QueryContext(ctx, "SELECT id,name,start_date,end_date,notes,revision FROM branches WHERE trip_id=? ORDER BY id", trip)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Branch{}
	for rows.Next() {
		var b Branch
		if err := rows.Scan(&b.ID, &b.Name, &b.Start, &b.End, &b.Notes, &b.Revision); err != nil {
			return nil, err
		}
		out = append(out, b)
	}
	return out, rows.Err()
}
func (s *Store) ChangeBranch(ctx context.Context, trip int64, b Branch, remove bool) error {
	if b.ID == 0 && !remove {
		_, err := s.DB.ExecContext(ctx, "INSERT INTO branches(trip_id,name,start_date,end_date,notes) VALUES(?,?,?,?,?)", trip, b.Name, b.Start, b.End, b.Notes)
		return err
	}
	query := `UPDATE branches SET name=?,start_date=?,end_date=?,notes=?,revision=revision+1
 WHERE trip_id=? AND id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM plans WHERE branch_id=branches.id AND (start_date<? OR end_date>?))`
	args := []any{b.Name, b.Start, b.End, b.Notes, trip, b.ID, b.Revision, b.Start, b.End}
	if remove {
		query = "DELETE FROM branches WHERE trip_id=? AND id=? AND revision=? AND NOT EXISTS(SELECT 1 FROM plans WHERE branch_id=branches.id)"
		args = []any{trip, b.ID, b.Revision}
	}
	res, err := s.DB.ExecContext(ctx, query, args...)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return ErrConflict
	}
	return nil
}
