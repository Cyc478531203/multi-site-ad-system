CREATE TABLE IF NOT EXISTS site_settings (
    name text PRIMARY KEY,
    value text NOT NULL
);
INSERT INTO site_settings VALUES ('site', 'platform') ON CONFLICT DO NOTHING;
