-- This identifier separates different databases served at the same origin.
CREATE TABLE cache_scope (id TEXT PRIMARY KEY);
INSERT INTO cache_scope VALUES(lower(hex(randomblob(16))));
