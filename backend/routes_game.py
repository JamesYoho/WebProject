import random
import string
from collections import defaultdict
from flask import Blueprint, request, jsonify, g, abort, current_app
from models import (
    db, Match, Participant, Prompt, Drawing, Guess,
    MatchStatus, GameRole, UserRole, MatchSettings, RemovedPlayer, MatchRematch
)
from sqlalchemy.sql import func

game_bp = Blueprint('game', __name__, url_prefix='/api')

MAX_CLUES_PER_PLAYER = 5


def membership(match_id):
    if g.user.role == UserRole.MODERATOR:
        abort(403, description='Moderators cannot participate in matches.')
    match = db.get_or_404(Match, match_id)
    if db.session.get(RemovedPlayer, (match_id, g.user.id)):
        abort(403, description='You were removed from this game.')
    participant = db.session.scalar(
        db.select(Participant).filter_by(match_id=match_id, user_id=g.user.id)
    )
    if participant is None:
        abort(403, description='Join this game first.')
    return match


def owned_game(match_id):
    match = membership(match_id)
    settings = db.session.get(MatchSettings, match_id)
    if settings is None or settings.owner_id != g.user.id:
        abort(403, description='Only this game’s host can do that.')
    return match, settings


def get_teams_map(match):
    """Group assigned participants by team_id, deterministically ordered by user_id."""
    teams = defaultdict(list)
    for p in match.participants:
        if p.team_id is not None:
            teams[p.team_id].append(p)
    for tid in teams:
        teams[tid].sort(key=lambda p: p.user_id)
    return dict(sorted(teams.items()))


def get_participant_and_teammate(match, user_id):
    me = next((p for p in match.participants if p.user_id == user_id), None)
    if me is None or me.team_id is None:
        return me, None
    teammate = next(
        (p for p in match.participants if p.team_id == me.team_id and p.user_id != user_id),
        None
    )
    return me, teammate


def get_assigned_prompt_ids(match, settings, user_id):
    """Split the match's prompt_ids in half so teammates never draw the same words."""
    if not settings or not settings.prompt_ids:
        return []
    teams = get_teams_map(match)
    me = next((p for p in match.participants if p.user_id == user_id), None)
    if me is None or me.team_id not in teams:
        return []
    members = teams[me.team_id]
    half = len(settings.prompt_ids) // 2
    slot_idx = next((i for i, p in enumerate(members) if p.user_id == user_id), 0)
    return settings.prompt_ids[:half] if slot_idx == 0 else settings.prompt_ids[half:half * 2]


def is_team_finished(match, settings, members):
    if len(members) != 2:
        return False
    expected_per_player = len(settings.prompt_ids) // 2 if settings else 0
    if expected_per_player == 0:
        return False
    for m in members:
        m_drawings = [d for d in match.drawings if d.drawer_id == m.user_id]
        if len(m_drawings) < expected_per_player:
            return False
        if any(d.guess is None for d in m_drawings):
            return False
    return True


def compute_player_state(match, settings, user_id):
    if match.status == MatchStatus.LOBBY:
        return {"phase": "lobby", "waitingFor": None}

    me, teammate = get_participant_and_teammate(match, user_id)
    if not me or not teammate:
        return {"phase": "lobby", "waitingFor": None}

    my_expected = len(get_assigned_prompt_ids(match, settings, user_id))
    tm_expected = len(get_assigned_prompt_ids(match, settings, teammate.user_id))

    my_drawings = [d for d in match.drawings if d.drawer_id == user_id]
    tm_drawings = [d for d in match.drawings if d.drawer_id == teammate.user_id]

    my_drawings_done = my_expected > 0 and len(my_drawings) >= my_expected
    tm_drawings_done = tm_expected > 0 and len(tm_drawings) >= tm_expected

    my_guesses_done = tm_drawings_done and all(d.guess is not None for d in tm_drawings)
    tm_guesses_done = my_drawings_done and all(d.guess is not None for d in my_drawings)

    if not my_drawings_done:
        return {"phase": "drawing", "waitingFor": None}
    if not tm_drawings_done:
        return {"phase": "waiting_draw", "waitingFor": teammate.user.username}
    if not my_guesses_done:
        return {"phase": "guessing", "waitingFor": None}
    if not tm_guesses_done:
        return {"phase": "waiting_guess", "waitingFor": teammate.user.username}
    return {"phase": "results", "waitingFor": None}


@game_bp.before_request
def check_game_membership():
    if request.view_args and 'match_id' in request.view_args:
        membership(request.view_args['match_id'])


@game_bp.route('/words', methods=['GET'])
def get_word_bank():
    if g.user.role != UserRole.MODERATOR:
        abort(403, description='Only moderators can view and edit the word bank.')

    prompts = list(db.session.scalars(db.select(Prompt).order_by(Prompt.id)))
    return jsonify(words=[
        {"word": p.word, "difficulty": p.difficulty}
        for p in prompts
    ])


@game_bp.route('/words', methods=['PUT'])
def set_word_bank():
    if g.user.role != UserRole.MODERATOR:
        abort(403, description='Only moderators can change, add, or remove words.')

    raw_words = (request.get_json() or {}).get('words')
    if not isinstance(raw_words, list) or not 1 <= len(raw_words) <= 100:
        abort(400, description='Enter 1–100 words.')

    cleaned = []
    seen = set()
    for item in raw_words:
        if not isinstance(item, dict):
            abort(400, description='Each word entry must include a word and difficulty.')

        word = item.get('word')
        difficulty = item.get('difficulty', 1)

        if not isinstance(word, str) or not 1 <= len(word.strip()) <= 100:
            abort(400, description='Each word must contain 1–100 characters.')
        if difficulty not in (1, 2, 3):
            abort(400, description='Difficulty must be Easy (1), Medium (2), or Hard (3).')

        word = word.strip()
        key = word.casefold()
        if key not in seen:
            seen.add(key)
            cleaned.append({"word": word, "difficulty": int(difficulty)})

    cleaned_map = {item["word"].casefold(): item for item in cleaned}
    existing_prompts = list(db.session.scalars(db.select(Prompt)))
    existing_map = {p.word.casefold(): p for p in existing_prompts}

    for lower_word, prompt in existing_map.items():
        if lower_word not in cleaned_map:
            db.session.delete(prompt)

    for lower_word, item in cleaned_map.items():
        if lower_word in existing_map:
            existing_map[lower_word].word = item["word"]
            existing_map[lower_word].difficulty = item["difficulty"]
        else:
            db.session.add(Prompt(word=item["word"], difficulty=item["difficulty"]))

    # Flush first so database constraints are checked before replacing the seed file.
    db.session.flush()
    write_seed = current_app.config.get('WRITE_SEED_WORDS')
    if write_seed:
        try:
            write_seed(cleaned)
        except OSError:
            db.session.rollback()
            current_app.logger.exception('Could not update seed_words.json')
            abort(500, description='Could not save the word bank to seed_words.json.')
    db.session.commit()
    return jsonify(status='ok', words=cleaned)


@game_bp.route('/match/<int:match_id>/players/<int:user_id>', methods=['DELETE'])
def kick_player(match_id, user_id):
    match, settings = owned_game(match_id)
    if user_id == settings.owner_id:
        abort(400, description='The host stays in their game.')
    participant = db.session.scalar(
        db.select(Participant).filter_by(match_id=match_id, user_id=user_id)
    )
    if participant is None:
        abort(404, description='Player not found in this game.')
    db.session.add(RemovedPlayer(match_id=match_id, user_id=user_id))
    db.session.delete(participant)
    db.session.commit()
    return jsonify(status='ok')


@game_bp.route('/match/<int:match_id>/start', methods=['POST'])
def start_match(match_id: int):
    match, settings = owned_game(match_id)
    if match.status != MatchStatus.LOBBY:
        abort(409, description='This game has already started.')

    unassigned = [p for p in match.participants if p.team_id is None]
    if unassigned:
        abort(400, description='Every player in the lobby must join a team before starting.')

    teams = get_teams_map(match)
    if not teams or any(len(members) != 2 for members in teams.values()):
        abort(400, description='Every team must have exactly 2 players before starting.')

    for members in teams.values():
        members[0].game_role = GameRole.DRAWER
        members[1].game_role = GameRole.GUESSER

    data = request.get_json() or {}
    difficulty = int(data.get('difficulty', 1))
    draw_time = int(data.get('drawTime', 10))

    # Pull up to MAX_CLUES_PER_PLAYER * 2 random words, trimmed to an even count
    ids = list(db.session.scalars(
        db.select(Prompt.id)
        .filter_by(difficulty=difficulty)
        .order_by(func.random())
        .limit(MAX_CLUES_PER_PLAYER * 2)
    ))
    if len(ids) % 2 == 1:
        ids.pop()

    if len(ids) < 2:
        abort(400, description=f'Need at least 2 words for difficulty tier {difficulty} to split between teammates.')

    settings.prompt_ids = ids
    settings.difficulty = difficulty
    settings.draw_time = draw_time
    match.status = MatchStatus.DRAWING

    db.session.commit()
    return jsonify(status='ok')


def generate_room_code() -> str:
    return ''.join(random.choices(string.ascii_uppercase, k=4))


@game_bp.route('/match/create', methods=['POST'])
def create_match():
    if g.user.role == UserRole.MODERATOR:
        abort(403, description='Moderators cannot host or play in matches.')

    user_id = g.user.id
    code = generate_room_code()
    while db.session.scalar(db.select(Match).filter_by(room_code=code)):
        code = generate_room_code()

    match = Match(room_code=code, status=MatchStatus.LOBBY)
    db.session.add(match)
    db.session.flush()

    db.session.add(MatchSettings(match_id=match.id, owner_id=user_id, prompt_ids=[]))

    participant = Participant(
        user_id=user_id,
        match_id=match.id,
        team_id=1,
        game_role=GameRole.DRAWER
    )
    db.session.add(participant)
    db.session.commit()

    return get_lobby(match.id)


@game_bp.route('/match/join', methods=['POST'])
def join_match():
    if g.user.role == UserRole.MODERATOR:
        abort(403, description='Moderators cannot host or play in matches.')
    data = request.get_json() or {}
    room_code = data.get('roomCode', '').upper().strip()
    user_id = g.user.id

    match = db.session.scalar(db.select(Match).filter_by(room_code=room_code))
    if not match:
        return jsonify({"error": "Room not found", "status": 404}), 404

    existing = db.session.scalar(
        db.select(Participant).filter_by(match_id=match.id, user_id=user_id)
    )
    if db.session.get(RemovedPlayer, (match.id, user_id)):
        abort(403, description='You were removed from this game.')
    if not existing and match.status != MatchStatus.LOBBY:
        abort(409, description='This game has already started.')

    if not existing:
        db.session.add(Participant(
            user_id=user_id,
            match_id=match.id,
            team_id=None,
            game_role=GameRole.DRAWER
        ))
        db.session.commit()

    return get_lobby(match.id)


@game_bp.route('/match/<int:match_id>/lobby', methods=['GET'])
def get_lobby(match_id: int):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    participants = [
        {
            "userId": p.user_id,
            "username": p.user.username,
            "teamId": p.team_id,
            "gameRole": p.game_role.value
        }
        for p in sorted(match.participants, key=lambda x: (x.team_id is None, x.team_id or 0, x.user_id))
    ]
    return jsonify({
        "match": {
            "id": match.id,
            "roomCode": match.room_code,
            "status": match.status.value,
            "ownerId": settings.owner_id if settings else None,
            "difficulty": settings.difficulty if settings else 1,
            "drawTime": settings.draw_time if settings else 10
        },
        "participants": participants,
        "playerState": compute_player_state(match, settings, g.user.id)
    })


@game_bp.route('/match/<int:match_id>/prompts', methods=['GET'])
def get_prompts(match_id):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    if settings is None:
        abort(409, description='Please create a new game.')
    if match.status == MatchStatus.LOBBY:
        abort(409, description='Wait for the host to start the game.')

    assigned_ids = get_assigned_prompt_ids(match, settings, g.user.id)
    prompts = [db.session.get(Prompt, pid) for pid in assigned_ids]
    return jsonify([
        {"id": p.id, "word": p.word, "difficulty": p.difficulty}
        for p in prompts if p is not None
    ])


@game_bp.route('/match/<int:match_id>/drawings', methods=['POST'])
def submit_drawings(match_id: int):
    match = db.get_or_404(Match, match_id)
    if match.status == MatchStatus.LOBBY:
        abort(409, description='This game has not started yet.')

    settings = db.session.get(MatchSettings, match_id)
    assigned_ids = set(get_assigned_prompt_ids(match, settings, g.user.id))
    data = request.get_json() or {}
    items = data.get('drawings', [])

    # Idempotent guard against duplicate submissions
    already_submitted = db.session.scalar(
        db.select(Drawing).filter_by(match_id=match_id, drawer_id=g.user.id)
    )
    if already_submitted:
        return jsonify({"status": "ok"})

    if not items or any(item.get('promptId') not in assigned_ids for item in items):
        abort(400, description='Submit drawings for your assigned prompts only.')

    for item in items:
        db.session.add(Drawing(
            match_id=match.id,
            drawer_id=g.user.id,
            prompt_id=item['promptId'],
            image_b64=item['imageB64']
        ))

    db.session.commit()
    return jsonify({"status": "ok"})


@game_bp.route('/match/<int:match_id>/drawings', methods=['GET'])
def get_drawings_to_guess(match_id: int):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    _, teammate = get_participant_and_teammate(match, g.user.id)
    if teammate is None:
        abort(409, description='No teammate found for this match.')

    expected = len(get_assigned_prompt_ids(match, settings, teammate.user_id))
    teammate_drawings = list(db.session.scalars(
        db.select(Drawing)
        .filter_by(match_id=match_id, drawer_id=teammate.user_id)
        .order_by(Drawing.id)
    ))

    # Gate 1: Wait until teammate has submitted all of their drawings
    if expected == 0 or len(teammate_drawings) < expected:
        return jsonify({
            "ready": False,
            "waitingFor": teammate.user.username,
            "drawerUsername": teammate.user.username,
            "drawings": []
        })

    return jsonify({
        "ready": True,
        "waitingFor": None,
        "drawerUsername": teammate.user.username,
        "drawings": [
            {"drawingId": d.id, "imageB64": d.image_b64}
            for d in teammate_drawings
        ]
    })


@game_bp.route('/match/<int:match_id>/guesses', methods=['POST'])
def submit_guesses(match_id: int):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    _, teammate = get_participant_and_teammate(match, g.user.id)
    if teammate is None:
        abort(409, description='No teammate found for this match.')

    data = request.get_json() or {}
    guesser_id = g.user.id

    for item in data.get('guesses', []):
        drawing = db.session.get(Drawing, item['drawingId'])
        if not drawing or drawing.match_id != match_id:
            abort(400, description='Drawing does not belong to this game.')
        if drawing.drawer_id != teammate.user_id:
            abort(403, description='You can only guess your teammate’s drawings.')

        guess_text = item['guessText'].strip()
        is_correct = guess_text.lower() == drawing.prompt.word.lower()

        existing_guess = db.session.scalar(
            db.select(Guess).filter_by(drawing_id=drawing.id)
        )
        if existing_guess:
            existing_guess.guesser_id = guesser_id
            existing_guess.guess_text = guess_text
            existing_guess.is_correct = is_correct
        else:
            db.session.add(Guess(
                drawing_id=drawing.id,
                guesser_id=guesser_id,
                guess_text=guess_text,
                is_correct=is_correct
            ))

    db.session.flush()

    # Check if every team in the match has finished guessing
    teams = get_teams_map(match)
    if teams and all(is_team_finished(match, settings, members) for members in teams.values()):
        match.status = MatchStatus.FINISHED

    db.session.commit()
    return jsonify({"status": "ok"})

def serialize_team_rounds(match, members):
    member_ids = {m.user_id for m in members}
    team_drawings = [d for d in match.drawings if d.drawer_id in member_ids]
    rounds = []
    score = 0
    for d in team_drawings:
        guess_text = d.guess.guess_text if d.guess else "(No guess)"
        is_correct = bool(d.guess and d.guess.is_correct)
        if is_correct:
            score += 1
        rounds.append({
            "promptWord": d.prompt.word,
            "imageB64": d.image_b64,
            "drawerUsername": d.drawer.username if d.drawer else "Player",
            "guesserUsername": d.guess.guesser.username if (d.guess and d.guess.guesser) else "Player",
            "guessText": guess_text,
            "isCorrect": is_correct
        })
    return rounds, score


@game_bp.route('/match/<int:match_id>/results', methods=['GET'])
def get_results(match_id: int):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    me, _ = get_participant_and_teammate(match, g.user.id)
    if me is None:
        abort(403, description='Not a participant in this match.')

    teams = get_teams_map(match)
    my_members = teams.get(me.team_id, [])

    # Gate 2: Require both members of your own team to finish guessing
    if not is_team_finished(match, settings, my_members):
        teammate = next((m for m in my_members if m.user_id != g.user.id), None)
        return jsonify({
            "teamReady": False,
            "waitingForTeammate": teammate.user.username if teammate else "your teammate"
        })

    my_rounds, my_score = serialize_team_rounds(match, my_members)

    # Gate 3: Check whether all other teams have finished
    waiting_on_teams = []
    leaderboard = []
    for tid, members in teams.items():
        member_names = [m.user.username for m in members]
        if not is_team_finished(match, settings, members):
            waiting_on_teams.append({"teamId": tid, "members": member_names})
            continue
        t_rounds, t_score = serialize_team_rounds(match, members)
        leaderboard.append({
            "teamId": tid,
            "members": member_names,
            "score": t_score,
            "total": len(t_rounds),
            "rounds": t_rounds
        })

    all_finished = len(waiting_on_teams) == 0 and len(teams) > 0
    winning_team_ids = []
    if all_finished:
        if match.status != MatchStatus.FINISHED:
            match.status = MatchStatus.FINISHED
            db.session.commit()
        leaderboard.sort(key=lambda row: (-row["score"], row["teamId"]))
        top_score = leaderboard[0]["score"]
        winning_team_ids = [row["teamId"] for row in leaderboard if row["score"] == top_score]

    rematch_link = db.session.get(MatchRematch, match.id)

    return jsonify({
        "teamReady": True,
        "matchId": match.id,
        "isHost": settings is not None and settings.owner_id == g.user.id,
        "rematchMatchId": rematch_link.new_match_id if rematch_link else None,
        "myTeamId": me.team_id,
        "myTeamMembers": [m.user.username for m in my_members],
        "myTeamScore": my_score,
        "myTeamTotal": len(my_rounds),
        "rounds": my_rounds,
        "allTeamsFinished": all_finished,
        "completedTeams": len(teams) - len(waiting_on_teams),
        "totalTeams": len(teams),
        "waitingOnTeams": waiting_on_teams,
        "winningTeamIds": winning_team_ids,
        "leaderboard": leaderboard if all_finished else []
    })

@game_bp.route('/match/<int:match_id>/rematch', methods=['POST'])
def create_rematch(match_id: int):
    match, settings = owned_game(match_id)
    if match.status != MatchStatus.FINISHED:
        abort(409, description='Finish the current game before starting a rematch.')

    existing_link = db.session.get(MatchRematch, match_id)
    if existing_link is not None:
        return get_lobby(existing_link.new_match_id)

    code = generate_room_code()
    while db.session.scalar(db.select(Match).filter_by(room_code=code)):
        code = generate_room_code()

    new_match = Match(room_code=code, status=MatchStatus.LOBBY)
    db.session.add(new_match)
    db.session.flush()

    db.session.add(MatchSettings(
        match_id=new_match.id,
        owner_id=settings.owner_id,
        prompt_ids=[],
        difficulty=settings.difficulty,
        draw_time=settings.draw_time,
    ))

    for p in sorted(match.participants, key=lambda x: (x.team_id is None, x.team_id or 0, x.user_id)):
        db.session.add(Participant(
            user_id=p.user_id,
            match_id=new_match.id,
            team_id=p.team_id,
            game_role=p.game_role,
        ))

    db.session.add(MatchRematch(old_match_id=match.id, new_match_id=new_match.id))
    db.session.commit()
    return get_lobby(new_match.id)


@game_bp.route('/match/<int:match_id>/leave', methods=['POST'])
def leave_lobby(match_id: int):
    match = db.get_or_404(Match, match_id)
    settings = db.session.get(MatchSettings, match_id)
    if match.status != MatchStatus.LOBBY:
        abort(409, description='You can only leave while in the lobby.')
    if settings and settings.owner_id == g.user.id:
        abort(400, description='The host cannot leave their own lobby.')

    participant = db.session.scalar(
        db.select(Participant).filter_by(match_id=match_id, user_id=g.user.id)
    )
    if participant is not None:
        db.session.delete(participant)
        db.session.commit()
    return jsonify(status='ok')


@game_bp.route('/match/<int:match_id>/team', methods=['POST', 'DELETE'])
def update_team(match_id: int):
    match = db.get_or_404(Match, match_id)
    if match.status != MatchStatus.LOBBY:
        abort(409, description='You can only change teams while in the lobby.')

    me = next((p for p in match.participants if p.user_id == g.user.id), None)
    if me is None:
        abort(403, description='Join this game first.')

    data = request.get_json(silent=True) or {}

    if request.method == 'DELETE' or ('teamId' in data and data['teamId'] is None and not data.get('newTeam')):
        me.team_id = None
        me.game_role = GameRole.DRAWER
        db.session.commit()
        return get_lobby(match_id)

    if data.get('newTeam'):
        used_teams = {p.team_id for p in match.participants if p.team_id is not None}
        target_team_id = 1
        while target_team_id in used_teams:
            target_team_id += 1
        me.team_id = target_team_id
        me.game_role = GameRole.DRAWER
        db.session.commit()
        return get_lobby(match_id)

    raw_team_id = data.get('teamId')
    if not isinstance(raw_team_id, int) or isinstance(raw_team_id, bool) or raw_team_id < 1:
        abort(400, description='Invalid team selection.')

    others = [p for p in match.participants if p.team_id == raw_team_id and p.user_id != g.user.id]
    if len(others) >= 2:
        abort(409, description=f'Team {raw_team_id} is already full.')

    me.team_id = raw_team_id
    me.game_role = GameRole.DRAWER if len(others) == 0 else GameRole.GUESSER
    db.session.commit()
    return get_lobby(match_id)
