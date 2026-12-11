CREATE TABLE IF NOT EXISTS settings(key text PRIMARY KEY, value text NOT NULL);
INSERT INTO settings VALUES ('open','09:00'),('close','20:00'),('closed','no') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS services(id serial PRIMARY KEY, name text UNIQUE NOT NULL, price int NOT NULL, minutes int NOT NULL);
INSERT INTO services(name,price,minutes) VALUES ('Haircut',150,30),('Beard trim',80,15),('Hair colour',500,60),('Facial',400,45) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS customers(phone text PRIMARY KEY, name text NOT NULL, points int NOT NULL DEFAULT 0, visits int NOT NULL DEFAULT 0, created timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS bookings(id serial PRIMARY KEY, day date NOT NULL, token int NOT NULL, phone text NOT NULL REFERENCES customers, service text NOT NULL, price int NOT NULL, minutes int NOT NULL,
 status text NOT NULL DEFAULT 'waiting' CHECK(status IN('waiting','serving','done','cancelled')), secret text NOT NULL, whatsapp boolean NOT NULL DEFAULT false, started timestamptz, finished timestamptz, UNIQUE(day,token));
-- one chair: only one row can ever be 'serving'
CREATE UNIQUE INDEX IF NOT EXISTS one_chair ON bookings(status) WHERE status='serving';
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON bookings(phone) WHERE status IN('waiting','serving');
CREATE TABLE IF NOT EXISTS messages(booking int NOT NULL, kind text NOT NULL, result text NOT NULL, at timestamptz DEFAULT now(), PRIMARY KEY(booking,kind));
INSERT INTO settings VALUES ('paused','no') ON CONFLICT DO NOTHING;
