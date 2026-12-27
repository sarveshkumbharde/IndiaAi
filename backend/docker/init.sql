\getenv app_password TOMATO_PASSWORD
CREATE ROLE tomato LOGIN PASSWORD :'app_password';
ALTER DATABASE tomato OWNER TO tomato;
