-- Live board updates: any change to a user's applications or apply queue notifies the API copies,
-- which push a "changed" event to that user's open tabs (see src/services/live.ts).
CREATE OR REPLACE FUNCTION notify_board_changed() RETURNS trigger AS $$
BEGIN
  PERFORM pg_notify('board_changed', COALESCE(NEW.user_id, OLD.user_id));
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER applications_board_changed AFTER INSERT OR UPDATE OR DELETE ON "applications" FOR EACH ROW EXECUTE FUNCTION notify_board_changed();
--> statement-breakpoint
CREATE TRIGGER apply_queue_board_changed AFTER INSERT OR UPDATE OR DELETE ON "apply_queue" FOR EACH ROW EXECUTE FUNCTION notify_board_changed();
