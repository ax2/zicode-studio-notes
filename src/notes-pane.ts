import { createContext } from "react";

// A shell can move a live pane to another sidebar or reading area without remounting the editor.
export const NotesPane = createContext<HTMLElement | null>(null);
