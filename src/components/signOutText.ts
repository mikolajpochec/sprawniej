/** why changes here couldn't be saved before signing out, and what to do first */
export function unsavedHere(viaConnector: boolean): string {
  return viaConnector
    ? 'The Sprawniej connector isn’t running, or you seem to be offline. If you sign out now, those changes are lost. Run “gh sprawniej” in a terminal and wait for "Saved" first.'
    : 'You seem to be offline. If you sign out now, those changes are lost. Connect to the internet and wait for "Saved" first.'
}
