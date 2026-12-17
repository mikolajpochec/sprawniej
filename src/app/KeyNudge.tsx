/**
 * Asks people signed in with a GitHub key to switch to the GitHub CLI, slowly and without forcing them
 * (features/onboarding/keyNudge.ts says when). Keys keep working either way.
 */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Warning } from "@/components/Warning";
import { useSync } from "@/sync/engine";
import { useSession } from "@/session";
import { Button } from "@/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
} from "@/ui/dialog";
import { ConnectorHelp } from "@/features/onboarding/ConnectorHelp";
import {
  canNudge,
  declined,
  loadNudge,
  nudgeDue,
  remindLater,
  saveNudge,
  type Nudge,
} from "@/features/onboarding/keyNudge";
import { connectorBlocked } from "@/features/onboarding/signInWay";
import { useJoinTeams } from "./joinTeamsState";
import { useTour } from "./tourState";

/** a moment after the workspace is up, so it doesn't jump at someone opening it */
const WAIT = 3000;

export function KeyNudge() {
  const token = useSession((s) => s.token);
  const login = useSession((s) => s.user?.login);
  const synced = useSync((s) => !!s.synced);
  const [which, setWhich] = useState<Nudge>(null);
  const [steps, setSteps] = useState(false);

  useEffect(() => {
    if (!synced || !login || !canNudge(token, connectorBlocked())) return;
    const t = setTimeout(() => {
      // not over another dialog, the first-visit tour or picking teams; it tries again next time
      const busy =
        useJoinTeams.getState().open ||
        useTour.getState().step !== null ||
        !!document.querySelector('[role="dialog"], [role="alertdialog"]');
      if (!busy) setWhich(nudgeDue(loadNudge(login), Date.now()));
    }, WAIT);
    return () => clearTimeout(t);
  }, [synced, login, token]);

  // signed in through the GitHub CLI meanwhile (in this tab or another): nothing left to ask
  const open = which !== null && !!login && canNudge(token, null);

  const close = (choice: "later" | "keep") => {
    if (!login) return;
    saveNudge(
      login,
      choice === "later" ? remindLater(Date.now()) : declined(Date.now()),
    );
    if (choice === "keep" && which === "ask")
      toast("You can switch any time in Settings, under Profile.");
    setWhich(null);
    setSteps(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(o) =>
        !o && close(which === "ask" || steps ? "later" : "keep")
      }
    >
      <DialogContent className="sm:max-w-lg">
        {steps ? (
          <>
            <DialogTitle>Switch to the GitHub CLI</DialogTitle>
            <DialogDescription className="sr-only">
              How to sign in through the GitHub CLI
            </DialogDescription>
            <ConnectorHelp />
            <DialogFooter>
              <Button variant="outline" onClick={() => close("later")}>
                Close
              </Button>
            </DialogFooter>
          </>
        ) : which === "ask" ? (
          <>
            <DialogTitle>Sign in through the GitHub CLI</DialogTitle>
            <DialogDescription>
              You’re signed in with a GitHub key. Signing in through the GitHub
              CLI is safer, takes a few minutes, and your work stays as it is.
            </DialogDescription>
            <Warning title="Keys are the less safe way, and will stop working">
              Anyone who gets the key from this browser can open and change
              every repository your GitHub account can. Sprawniej will stop
              accepting keys in a future version.
            </Warning>
            <DialogFooter className="gap-2 sm:justify-between">
              <Button variant="ghost" onClick={() => close("keep")}>
                Keep using the key
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <Button variant="outline" onClick={() => close("later")}>
                  Remind me later
                </Button>
                <Button autoFocus onClick={() => setSteps(true)}>
                  Switch now
                </Button>
              </div>
            </DialogFooter>
          </>
        ) : (
          <>
            <DialogTitle>Still signed in with a GitHub key</DialogTitle>
            <DialogDescription>
              Signing in through the GitHub CLI is safer, and Sprawniej will
              stop accepting keys in a future version.
            </DialogDescription>
            <DialogFooter>
              <Button variant="ghost" onClick={() => close("keep")}>
                Not now
              </Button>
              <Button autoFocus onClick={() => setSteps(true)}>
                Switch now
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
