import type { TeamProfile } from '../dashboard/teams.ts';
import { createContext } from 'react';

// Controls presentation only. Every operation is authorized again by the API.
export type Actor = { id: string; role: 'owner' | 'admin' | 'member'; openingProfile?: TeamProfile | null };
export const AccessActor = createContext<Actor | null>(null);
