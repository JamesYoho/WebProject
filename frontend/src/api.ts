import { User, LobbyState, Prompt, SubmitDrawingsPayload, DrawingToGuess, DrawingsToGuessResponse, SubmitGuessesPayload, MatchResults, MatchResultsResponse } from './types';

export class ApiError extends Error {
    constructor(message: string, public status: number) { super(message); }
}
async function request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const response = await fetch(`/api${path}`, {
        method, credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-Pictionary-Request': '1' },
        body: body === undefined ? undefined : JSON.stringify(body)
    });
    
    // Read as text first to avoid crashing on empty responses
    const text = await response.text();
    const data = text ? JSON.parse(text) : {};
    
    if (!response.ok) throw new ApiError(data.error || 'Request failed.', response.status);
    return data as T;
}
export interface WordBankItem {
    word: string;
    difficulty: 1 | 2 | 3;
}
export const apiLogin = (username: string, password: string) => request<User>('/auth/login', 'POST', { username, password });
export const apiJoin = (username: string) => request<User>('/auth/join', 'POST', { username });
export const apiMe = () => request<User>('/auth/me');
export const apiLogout = () => request<void>('/auth/logout', 'POST');
export const apiCreateMatch = (_userId: number) => request<LobbyState>('/match/create', 'POST', {});
export const apiJoinMatch = (roomCode: string, _userId: number) => request<LobbyState>('/match/join', 'POST', { roomCode });
export const apiGetLobby = (id: number) => request<LobbyState>(`/match/${id}/lobby`);
export const apiGetWords = () => request<{ words: WordBankItem[] }>('/words');
export const apiSetWords = (words: WordBankItem[]) => request<{ status: string; words: WordBankItem[] }>('/words', 'PUT', { words });
export const apiKick = (id: number, userId: number) => request<void>(`/match/${id}/players/${userId}`, 'DELETE');
export const apiStart = (id: number, difficulty: number, drawTime: number) =>
    request<void>(`/match/${id}/start`, 'POST', { difficulty, drawTime });
export const apiGetPrompts = (id: number) => request<Prompt[]>(`/match/${id}/prompts`);
export const apiSubmitDrawings = (payload: SubmitDrawingsPayload) => request<void>(`/match/${payload.matchId}/drawings`, 'POST', payload);
export const apiGetDrawingsToGuess = (id: number) => request<DrawingToGuess[]>(`/match/${id}/drawings`);
export const apiGetDrawings = (matchId: number) => request<DrawingsToGuessResponse>(`/match/${matchId}/drawings`, 'GET');

export const apiGetResults = (matchId: number) => request<MatchResultsResponse>(`/match/${matchId}/results`, 'GET');
export const apiSubmitGuesses = (payload: SubmitGuessesPayload) => request<void>(`/match/${payload.matchId}/guesses`, 'POST', payload);
export const apiSetUserRole = (role: 'player' | 'moderator') => request<User>('/auth/role', 'POST', { role });
export const apiRematch = (matchId: number) =>
    request<LobbyState>(`/match/${matchId}/rematch`, 'POST');

export const apiLeaveMatch = (matchId: number) =>
    request<{ status: string }>(`/match/${matchId}/leave`, 'POST');

export const apiJoinTeam = (matchId: number, teamId: number) =>
    request<LobbyState>(`/match/${matchId}/team`, 'POST', { teamId });

export const apiJoinNewTeam = (matchId: number) =>
    request<LobbyState>(`/match/${matchId}/team`, 'POST', { newTeam: true });

export const apiLeaveTeam = (matchId: number) =>
    request<LobbyState>(`/match/${matchId}/team`, 'DELETE');
