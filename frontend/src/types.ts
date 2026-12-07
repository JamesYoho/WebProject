/**
 * types.ts
 * 
 * Centralized TypeScript interfaces for the Pictionary web app.
 * This guarantees the frontend expects the exact JSON structures 
 * that the Flask backend sends and receives.
 */


export type UserRole = 'player' | 'moderator';

export interface User {
    id: number;
    username: string;
    role: UserRole;
}

export type MatchStatus = 'lobby' | 'drawing' | 'guessing' | 'finished';
export type GameRole = 'drawer' | 'guesser';

export interface Match {
    id: number;
    roomCode: string;
    status: 'lobby' | 'drawing' | 'guessing' | 'finished';
    ownerId?: number;
    difficulty?: number;
    drawTime?: number;
}

export interface Participant {
    userId: number;
    username: string;
    teamId: number;
    gameRole: GameRole;
}

export interface PlayerState {
    phase: 'lobby' | 'drawing' | 'waiting_draw' | 'guessing' | 'waiting_guess' | 'results';
    waitingFor: string | null;
}

export interface LobbyState {
    match: Match;
    participants: Participant[];
    playerState?: PlayerState;
}

export interface Prompt {
    id: number;
    word: string;
    difficulty: number;
}

export interface DrawingSubmission {
    promptId: number;
    imageB64: string;
}

export interface SubmitDrawingsPayload {
    matchId: number;
    drawerId: number;
    drawings: DrawingSubmission[];
}

export interface DrawingToGuess {
    drawingId: number;
    imageB64: string;
}

export interface DrawingsToGuessResponse {
    ready: boolean;
    waitingFor: string | null;
    drawerUsername: string | null;
    drawings: { drawingId: number; imageB64: string }[];
}

export interface GuessSubmission {
    drawingId: number;
    guessText: string;
}

export interface SubmitGuessesPayload {
    matchId: number;
    guesserId?: number; // or delete this line
    guesses: { drawingId: number; guessText: string }[];
}

export interface RoundResult {
    promptWord: string;
    imageB64: string;
    drawerUsername: string;
    guesserUsername: string;
    guessText: string;
    isCorrect: boolean;
}

export interface MatchResults {
    matchId: number;
    winningTeamId: number;
    teamScores: Record<number, number>;
    rounds: RoundResult[];
}

export interface TeamStanding {
    teamId: number;
    members: string[];
    score: number;
    total: number;
}

export interface MatchResultsResponse {
    teamReady: boolean;
    waitingForTeammate?: string;
    matchId?: number;
    myTeamId?: number;
    myTeamMembers?: string[];
    myTeamScore?: number;
    myTeamTotal?: number;
    rounds?: {
        promptWord: string;
        imageB64: string;
        drawerUsername: string;
        guesserUsername: string;
        guessText: string;
        isCorrect: boolean;
    }[];
    allTeamsFinished?: boolean;
    completedTeams?: number;
    totalTeams?: number;
    waitingOnTeams?: { teamId: number; members: string[] }[];
    winningTeamIds?: number[];
    leaderboard?: TeamStanding[];
}