import sqlite3, os
from datetime import datetime
from flask import (Flask, render_template, request, redirect, url_for,
                   session, flash, g, jsonify, send_from_directory)
from werkzeug.security import generate_password_hash, check_password_hash
from werkzeug.utils import secure_filename

app = Flask(__name__)
app.secret_key = "change_this_secret_key_2025"

DATABASE      = os.path.join(os.path.dirname(__file__), "users.db")
UPLOAD_FOLDER = os.path.join(os.path.dirname(__file__), "static", "uploads")
ALLOWED_EXT   = {"png","jpg","jpeg","gif","pdf","docx","xlsx","txt","zip","mp4","mp3","pptx","csv"}

app.config["UPLOAD_FOLDER"] = UPLOAD_FOLDER
app.config["MAX_CONTENT_LENGTH"] = 32 * 1024 * 1024
os.makedirs(UPLOAD_FOLDER, exist_ok=True)


# ── DB ────────────────────────────────────────────────────────────────────────
def get_db():
    if "db" not in g:
        g.db = sqlite3.connect(DATABASE)
        g.db.row_factory = sqlite3.Row
    return g.db

@app.teardown_appcontext
def close_db(e=None):
    db = g.pop("db", None)
    if db: db.close()

def init_db():
    db = sqlite3.connect(DATABASE)
    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id         INTEGER PRIMARY KEY AUTOINCREMENT,
            username   TEXT NOT NULL UNIQUE,
            email      TEXT NOT NULL UNIQUE,
            password   TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS messages (
            id           INTEGER PRIMARY KEY AUTOINCREMENT,
            sender_id    INTEGER NOT NULL REFERENCES users(id),
            recipient_id INTEGER NOT NULL REFERENCES users(id),
            body         TEXT    NOT NULL DEFAULT '',
            file_stored  TEXT    DEFAULT NULL,
            file_name    TEXT    DEFAULT NULL,
            file_size    INTEGER DEFAULT NULL,
            is_read      INTEGER NOT NULL DEFAULT 0,
            sent_at      TEXT    NOT NULL DEFAULT (datetime('now'))
        );
    """)
    db.commit()
    db.close()
    print("Database ready.")

def allowed(filename):
    return "." in filename and filename.rsplit(".",1)[1].lower() in ALLOWED_EXT

def human_size(b):
    for u in ["B","KB","MB","GB"]:
        if b < 1024: return f"{b:.1f} {u}"
        b /= 1024
    return f"{b:.1f} TB"


# ── Auth ──────────────────────────────────────────────────────────────────────
@app.route("/")
def index():
    return redirect(url_for("home") if "user_id" in session else url_for("login"))

@app.route("/login", methods=["GET","POST"])
def login():
    if "user_id" in session: return redirect(url_for("home"))
    if request.method == "POST":
        ident = request.form.get("identifier","").strip()
        pw    = request.form.get("password","")
        if not ident or not pw:
            flash("Please fill in all fields.", "error")
            return render_template("login.html")
        db   = get_db()
        user = db.execute("SELECT * FROM users WHERE username=? OR email=?", (ident,ident)).fetchone()
        if user and check_password_hash(user["password"], pw):
            session["user_id"]  = user["id"]
            session["username"] = user["username"]
            return redirect(url_for("home"))
        flash("Incorrect username/email or password.", "error")
    return render_template("login.html")

@app.route("/register", methods=["GET","POST"])
def register():
    if "user_id" in session: return redirect(url_for("home"))
    if request.method == "POST":
        username = request.form.get("username","").strip()
        email    = request.form.get("email","").strip().lower()
        password = request.form.get("password","")
        confirm  = request.form.get("confirm","")
        if not all([username, email, password, confirm]):
            flash("All fields are required.", "error"); return render_template("register.html")
        if len(username) < 3:
            flash("Username must be at least 3 characters.", "error"); return render_template("register.html")
        if len(password) < 6:
            flash("Password must be at least 6 characters.", "error"); return render_template("register.html")
        if password != confirm:
            flash("Passwords do not match.", "error"); return render_template("register.html")
        db = get_db()
        if db.execute("SELECT id FROM users WHERE username=?", (username,)).fetchone():
            flash("That username is already taken.", "error"); return render_template("register.html")
        if db.execute("SELECT id FROM users WHERE email=?", (email,)).fetchone():
            flash("That email is already registered.", "error"); return render_template("register.html")
        db.execute("INSERT INTO users (username,email,password) VALUES (?,?,?)",
                   (username, email, generate_password_hash(password)))
        db.commit()
        flash("Account created! You can now log in.", "success")
        return redirect(url_for("login"))
    return render_template("register.html")

@app.route("/logout")
def logout():
    session.clear()
    return redirect(url_for("login"))


# ── Messenger home ────────────────────────────────────────────────────────────
@app.route("/home")
def home():
    if "user_id" not in session: return redirect(url_for("login"))
    uid = session["user_id"]
    db  = get_db()

    # All conversations sorted by latest message
    conversations = db.execute("""
        SELECT u.id, u.username,
               latest.body, latest.file_name, latest.sent_at, latest.sender_id,
               (SELECT COUNT(*) FROM messages
                WHERE sender_id=u.id AND recipient_id=? AND is_read=0) AS unread
        FROM users u
        JOIN (
            SELECT CASE WHEN sender_id=? THEN recipient_id ELSE sender_id END AS other_id,
                   body, file_name, sent_at, sender_id,
                   MAX(sent_at) AS mx
            FROM messages
            WHERE sender_id=? OR recipient_id=?
            GROUP BY other_id
        ) latest ON latest.other_id = u.id
        WHERE u.id != ?
        ORDER BY latest.mx DESC
    """, (uid, uid, uid, uid, uid)).fetchall()

    return render_template("home.html", conversations=conversations)


# ── API: search ───────────────────────────────────────────────────────────────
@app.route("/api/search")
def api_search():
    if "user_id" not in session: return jsonify([])
    q   = request.args.get("q","").strip()
    uid = session["user_id"]
    if not q: return jsonify([])
    rows = get_db().execute(
        "SELECT id, username FROM users WHERE id!=? AND username LIKE ? LIMIT 8",
        (uid, f"%{q}%")
    ).fetchall()
    return jsonify([{"id": r["id"], "username": r["username"]} for r in rows])


# ── API: user info ────────────────────────────────────────────────────────────
@app.route("/api/user/<int:uid>")
def api_user(uid):
    if "user_id" not in session: return jsonify({})
    u = get_db().execute("SELECT id, username FROM users WHERE id=?", (uid,)).fetchone()
    return jsonify({"id": u["id"], "username": u["username"]}) if u else jsonify({})


# ── API: load conversation ────────────────────────────────────────────────────
@app.route("/api/conversation/<int:other_id>")
def api_conversation(other_id):
    if "user_id" not in session: return jsonify([])
    uid = session["user_id"]
    db  = get_db()
    db.execute("UPDATE messages SET is_read=1 WHERE sender_id=? AND recipient_id=? AND is_read=0",
               (other_id, uid))
    db.commit()
    rows = db.execute("""
        SELECT id, sender_id, body, file_stored, file_name, file_size, sent_at
        FROM messages
        WHERE (sender_id=? AND recipient_id=?) OR (sender_id=? AND recipient_id=?)
        ORDER BY sent_at ASC
    """, (uid, other_id, other_id, uid)).fetchall()

    return jsonify([{
        "id":        r["id"],
        "mine":      r["sender_id"] == uid,
        "body":      r["body"],
        "file_name": r["file_name"],
        "file_size": human_size(r["file_size"]) if r["file_size"] else None,
        "file_url":  url_for("download", msg_id=r["id"]) if r["file_stored"] else None,
        "sent_at":   r["sent_at"],
    } for r in rows])


# ── API: send message ─────────────────────────────────────────────────────────
@app.route("/api/send", methods=["POST"])
def api_send():
    if "user_id" not in session: return jsonify({"ok": False}), 401
    uid  = session["user_id"]
    rid  = request.form.get("recipient_id","")
    body = request.form.get("body","").strip()
    file = request.files.get("file")

    if not rid: return jsonify({"ok": False, "error": "No recipient"}), 400
    if not body and (not file or not file.filename):
        return jsonify({"ok": False, "error": "Message or file required"}), 400

    fs = fn = fsize = None
    if file and file.filename and allowed(file.filename):
        safe  = secure_filename(file.filename)
        stamp = datetime.utcnow().strftime("%Y%m%d%H%M%S%f")
        fs    = f"{uid}_{stamp}_{safe}"
        file.save(os.path.join(app.config["UPLOAD_FOLDER"], fs))
        fn    = safe
        fsize = os.path.getsize(os.path.join(app.config["UPLOAD_FOLDER"], fs))

    db  = get_db()
    cur = db.execute(
        "INSERT INTO messages (sender_id,recipient_id,body,file_stored,file_name,file_size) VALUES (?,?,?,?,?,?)",
        (uid, int(rid), body, fs, fn, fsize)
    )
    db.commit()
    mid = cur.lastrowid
    row = db.execute("SELECT sent_at FROM messages WHERE id=?", (mid,)).fetchone()

    return jsonify({
        "ok":       True,
        "id":       mid,
        "mine":     True,
        "body":     body,
        "file_name": fn,
        "file_size": human_size(fsize) if fsize else None,
        "file_url":  url_for("download", msg_id=mid) if fs else None,
        "sent_at":   row["sent_at"] if row else "",
    })


# ── Download file ─────────────────────────────────────────────────────────────
@app.route("/download/<int:msg_id>")
def download(msg_id):
    if "user_id" not in session: return redirect(url_for("login"))
    uid = session["user_id"]
    db  = get_db()
    msg = db.execute(
        "SELECT * FROM messages WHERE id=? AND (sender_id=? OR recipient_id=?)",
        (msg_id, uid, uid)
    ).fetchone()
    if not msg or not msg["file_stored"]: return "File not found", 404
    return send_from_directory(app.config["UPLOAD_FOLDER"], msg["file_stored"],
                               as_attachment=True, download_name=msg["file_name"])


if __name__ == "__main__":
    init_db()
    app.run(debug=True)