import os
import secrets
import sqlite3
from pathlib import Path
import click
from werkzeug.security import generate_password_hash
from werkzeug.exceptions import HTTPException
from flask import Flask, jsonify, send_from_directory, abort
from sqlalchemy import event, text
from sqlalchemy.engine import Engine
from models import db, Prompt, User, UserRole
from routes_auth import auth_bp
from routes_game import game_bp

FRONTEND_DIST = Path(__file__).resolve().parent.parent / 'frontend' / 'dist'

app = Flask(__name__, static_folder=None)
Path(app.instance_path).mkdir(parents=True, exist_ok=True)
key_path = Path(app.instance_path) / 'session.key'
if not key_path.exists():
    key_path.write_text(secrets.token_hex(32))
    key_path.chmod(0o600)

app.config.update(
    SECRET_KEY=os.environ.get('SECRET_KEY') or key_path.read_text().strip(),
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE='Lax',
    SESSION_COOKIE_SECURE=os.environ.get('COOKIE_SECURE') == '1',
    SQLALCHEMY_DATABASE_URI='sqlite:///pictionary.db',
    SQLALCHEMY_TRACK_MODIFICATIONS=False,
    SQLALCHEMY_ENGINE_OPTIONS={'connect_args': {'timeout': 15}},
)


@event.listens_for(Engine, 'connect')
def set_sqlite_pragma(dbapi_connection, _connection_record):
    if isinstance(dbapi_connection, sqlite3.Connection):
        cursor = dbapi_connection.cursor()
        cursor.execute('PRAGMA journal_mode=WAL;')
        cursor.execute('PRAGMA synchronous=NORMAL;')
        cursor.execute('PRAGMA busy_timeout=5000;')
        cursor.close()


db.init_app(app)
app.register_blueprint(auth_bp)
app.register_blueprint(game_bp)

def ensure_nullable_team_id():
    """Migrate legacy SQLite participants.team_id NOT NULL column to nullable."""
    cols = db.session.execute(text("PRAGMA table_info(participants)")).fetchall()
    team_col = next((c for c in cols if c[1] == 'team_id'), None)
    if team_col and team_col[3] == 1:
        db.session.execute(text("PRAGMA foreign_keys=OFF"))
        db.session.execute(text("""
            CREATE TABLE participants_new (
                id INTEGER NOT NULL,
                user_id INTEGER NOT NULL,
                match_id INTEGER NOT NULL,
                team_id INTEGER,
                game_role VARCHAR(7) NOT NULL,
                PRIMARY KEY (id),
                FOREIGN KEY(user_id) REFERENCES users (id),
                FOREIGN KEY(match_id) REFERENCES matches (id)
            )
        """))
        db.session.execute(text(
            "INSERT INTO participants_new (id, user_id, match_id, team_id, game_role) "
            "SELECT id, user_id, match_id, team_id, game_role FROM participants"
        ))
        db.session.execute(text("DROP TABLE participants"))
        db.session.execute(text("ALTER TABLE participants_new RENAME TO participants"))
        db.session.execute(text("PRAGMA foreign_keys=ON"))
        db.session.commit()


with app.app_context():
    db.create_all()
    ensure_nullable_team_id()
    # Seed 3 starter prompts if DB is empty
    if not db.session.scalar(db.select(Prompt)):
        db.session.add_all([
            Prompt(word="Cat", difficulty=1),
            Prompt(word="Sun", difficulty=1),
            Prompt(word="Pizza", difficulty=1),
        ])
        db.session.commit()


@app.errorhandler(HTTPException)
def api_error(error):
    return jsonify(error=error.description), error.code


@app.route('/', defaults={'path': ''})
@app.route('/<path:path>')
def serve_frontend(path):
    if path.startswith('api/'):
        abort(404, description='API endpoint not found.')
    if not (FRONTEND_DIST / 'index.html').exists():
        abort(404, description='Frontend build not found. Run "npm run build" in frontend/ or connect via Vite.')
    if path and (FRONTEND_DIST / path).is_file():
        return send_from_directory(FRONTEND_DIST, path)
    return send_from_directory(FRONTEND_DIST, 'index.html')


@app.cli.command('create-moderator')
@click.argument('username')
@click.password_option(confirmation_prompt=True)
def create_moderator(username, password):
    """Create or promote a moderator, setting their password."""
    username = username.strip()
    if not username or not password:
        raise click.ClickException('Username and password are required.')
    user = db.session.scalar(db.select(User).filter_by(username=username))
    if user is None:
        user = User(username=username, password_hash=generate_password_hash(password))
        db.session.add(user)
    user.role = UserRole.MODERATOR
    user.password_hash = generate_password_hash(password)
    db.session.commit()
    click.echo(f'Moderator {username} is ready.')


if __name__ == '__main__':
    app.run(host='0.0.0.0', port=5000, debug=True, threaded=True)