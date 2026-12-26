CREATE TABLE IF NOT EXISTS site_settings (
    name text PRIMARY KEY,
    value text NOT NULL
);
INSERT INTO site_settings VALUES ('site', 'platform') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS members (
    username text PRIMARY KEY, name text NOT NULL,
    role text NOT NULL CHECK (role IN ('admin','advertiser','publisher')),
    password_hash text NOT NULL, key_hash text UNIQUE,
    enabled boolean NOT NULL DEFAULT true, slot_enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE IF NOT EXISTS campaigns (
    id serial PRIMARY KEY, owner text NOT NULL REFERENCES members,
    title text NOT NULL, category text NOT NULL, image text NOT NULL, landing text NOT NULL,
    product int, budget int NOT NULL CHECK (budget > 0),
    spent int NOT NULL DEFAULT 0 CHECK (spent BETWEEN 0 AND budget),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','paused')),
    reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS interests (
    visitor text NOT NULL, category text NOT NULL, views int NOT NULL DEFAULT 1,
    owner text REFERENCES members, product int, seen_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY(visitor,category)
);
-- Before v0.5.5, admin-only preferences inherited the initial count of a shop visit.
-- Never rewrite a profile that already has a product or a merchant.
UPDATE interests SET views=0 WHERE owner IS NULL AND product IS NULL AND views=1;
CREATE TABLE IF NOT EXISTS view_events (
    owner text NOT NULL REFERENCES members, event_id text NOT NULL,
    PRIMARY KEY(owner,event_id)
);
CREATE TABLE IF NOT EXISTS deliveries (
    token text PRIMARY KEY, publisher text NOT NULL REFERENCES members, visitor text NOT NULL,
    campaign int NOT NULL REFERENCES campaigns, created_at timestamptz NOT NULL DEFAULT now()
);
-- Existing active deliveries and their publishers start at revision zero.
ALTER TABLE members ADD COLUMN IF NOT EXISTS slot_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS slot_revision bigint NOT NULL DEFAULT 0;
-- A resumed campaign must not accept previously issued, unsettled receipts.
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS campaign_revision bigint NOT NULL DEFAULT 0;
ALTER TABLE deliveries ADD COLUMN IF NOT EXISTS campaign_revision bigint NOT NULL DEFAULT 0;
CREATE TABLE IF NOT EXISTS ledger (
    token text NOT NULL REFERENCES deliveries, kind text NOT NULL CHECK (kind IN ('impression','click')),
    cents int NOT NULL CHECK (cents > 0), occurred_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY(token,kind)
);
CREATE INDEX IF NOT EXISTS deliveries_campaign ON deliveries(campaign);
CREATE INDEX IF NOT EXISTS deliveries_publisher ON deliveries(publisher);
CREATE INDEX IF NOT EXISTS interests_recent ON interests(visitor,seen_at DESC);
