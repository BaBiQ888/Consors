-- Docker development only. Keep synthetic integration data out of the office.
CREATE DATABASE consors_test;
REVOKE ALL ON DATABASE consors_test FROM PUBLIC;
GRANT CONNECT, CREATE ON DATABASE consors_test TO consors_app;
