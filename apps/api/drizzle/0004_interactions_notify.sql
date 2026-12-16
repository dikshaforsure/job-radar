-- Saves and dismissals also change a user's feed: notify so every API copy drops its cached scoring.
CREATE TRIGGER interactions_board_changed AFTER INSERT OR UPDATE OR DELETE ON "interactions" FOR EACH ROW EXECUTE FUNCTION notify_board_changed();
