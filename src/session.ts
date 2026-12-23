/**
 * Who is signed in and which workspace is open. Lives in this browser only (localStorage), never in the repo.
 * The GitHub key is kept here; signing out removes it together with the local copies of workspaces.
 */
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { RepoRef } from '@/github/api'
import type { Person } from '@/model/schema'
import { giveUpOnSavedSession, keptSession, SESSION_KEY } from '@/sessionStore'

export interface Session {
  token: string
  /** you, as GitHub knows you */
  user: Person | null
  workspace: RepoRef | null
  /** workspaces opened before, newest first */
  recent: RepoRef[]
  /** first-visit tips already shown */
  toured: boolean
  signIn: (token: string, user: Person) => void
  open: (ws: RepoRef) => void
  close: () => void
  signOut: () => void
  set: (patch: Partial<Pick<Session, 'toured' | 'user'>>) => void
}

export const useSession = create<Session>()(
  persist(
    (set) => ({
      token: '',
      user: null,
      workspace: null,
      recent: [],
      toured: false,
      // signing in or out on purpose is saved even over a sign-in this browser couldn't hand over
      signIn: (token, user) => {
        giveUpOnSavedSession()
        set({ token, user })
      },
      open: (ws) =>
        set((s) => ({
          workspace: ws,
          recent: [ws, ...s.recent.filter((r) => `${r.owner}/${r.repo}`.toLowerCase() !== `${ws.owner}/${ws.repo}`.toLowerCase())].slice(0, 10),
        })),
      close: () => set({ workspace: null }),
      signOut: () => {
        giveUpOnSavedSession()
        set({ token: '', user: null, workspace: null, recent: [], toured: false })
      },
      set: (patch) => set(patch),
    }),
    { name: SESSION_KEY, storage: createJSONStorage(() => keptSession(() => localStorage)) },
  ),
)

/**
 * Another tab signed in as someone else, connected this browser again or signed out: the key saved there isn't the
 * one this tab uses. This tab then starts over with the new one, so it never keeps asking with a key that is gone.
 */
export function tokenChangedElsewhere(e: { key: string | null; newValue: string | null }, mine: string): boolean {
  if (e.key !== SESSION_KEY) return false
  if (e.newValue === null) return mine !== ''
  try {
    const saved = (JSON.parse(e.newValue) as { state?: { token?: unknown } }).state?.token
    return typeof saved === 'string' && saved !== mine
  } catch {
    return false
  }
}

/** starts this tab over when another one changes who is signed in (tokenChangedElsewhere) */
export function watchOtherTabs() {
  window.addEventListener('storage', (e) => {
    if (tokenChangedElsewhere(e, useSession.getState().token)) location.reload()
  })
}
