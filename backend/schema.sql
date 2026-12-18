CREATE EXTENSION IF NOT EXISTS postgis;
CREATE TABLE IF NOT EXISTS ocean_month (
    month_start date PRIMARY KEY,
    dataset text NOT NULL,
    expected integer NOT NULL CHECK (expected >= 0),
    synced_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS ocean_event (
    month_start date NOT NULL REFERENCES ocean_month(month_start) ON DELETE CASCADE,
    event_id text NOT NULL,
    started timestamptz NOT NULL,
    ended timestamptz NOT NULL CHECK (ended >= started),
    vessel_id text,
    vessel_name text,
    flag text,
    location geometry(Point,4326) NOT NULL,
    PRIMARY KEY (month_start, event_id)
);
CREATE INDEX IF NOT EXISTS ocean_location ON ocean_event USING gist(location);
CREATE INDEX IF NOT EXISTS ocean_page ON ocean_event(month_start, started, event_id);
