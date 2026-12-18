import { createContext } from 'react';
import { emptyNotebook } from './journalLibrary.ts';

export const SharedNotes = createContext(emptyNotebook);
