/** The way back to a GitHub key, kept small and below the GitHub CLI's steps, and why a key is shown instead of them. */
import { Warning } from '@/components/Warning'

export function KeyInstead({ onPick }: { onPick: () => void }) {
  return (
    <p className="mt-6 border-t pt-4 text-sm text-muted-foreground">
      Can’t install apps on this computer?{' '}
      <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={onPick}>
        Sign in with a GitHub key
      </button>{' '}
      instead.
    </p>
  )
}

/** why the GitHub CLI isn't offered here, when it can't be used */
export function WhyKey({ blocked }: { blocked: 'safari' | 'phone' | null }) {
  if (!blocked) return null
  return (
    <Warning className="mb-5">
      {blocked === 'phone'
        ? 'The GitHub CLI runs only on a computer, so on a phone or tablet you sign in with a GitHub key.'
        : 'Safari can’t talk to the GitHub CLI on your computer. Open Sprawniej in Chrome, Edge or Firefox to sign in through it, or use a GitHub key here.'}
    </Warning>
  )
}
