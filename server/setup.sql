-- À lancer une fois avec le superutilisateur :
--   & "C:\Program Files\PostgreSQL\18\bin\psql.exe" -U postgres -v pw=MOT_DE_PASSE -f server/setup.sql
-- Crée le compte boutik et sa base. Les tables sont créées par le serveur au démarrage.
CREATE ROLE boutik LOGIN PASSWORD :'pw';
CREATE DATABASE boutik_vinker OWNER boutik ENCODING 'UTF8' LOCALE 'C' TEMPLATE template0;
