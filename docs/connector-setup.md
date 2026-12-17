# Signing in with the GitHub CLI connector

Sprawniej talks to GitHub through the **GitHub CLI** (`gh`), using a small connector installed on your computer. Your
sign-in stays in gh, and your browser keeps no GitHub key. You set it up once, in a terminal, and it takes a few
minutes.

It works on a Mac, Linux and Windows, in Chrome, Edge or Firefox. On a phone, a tablet or in Safari, sign in with a
GitHub key instead.

## Set it up

1. Install the GitHub CLI from [cli.github.com](https://cli.github.com), then sign in to GitHub with it. Skip this if
   you use it already.

   ```sh
   gh auth login
   ```

2. Install the connector.

   ```sh
   gh extension install mikolajpochec/gh-sprawniej
   ```

3. Start it.

   ```sh
   gh sprawniej
   ```

   The first time, it asks two questions. Press Enter to pick the answer in capitals.
   - **Start the connector when you log in?** Say yes (on a Mac or Linux), so Sprawniej can always save. On Windows,
     or if you say no, run `gh sprawniej` again after you restart your computer.
   - **Open the browser by itself for new links?** Say yes, unless you'd rather copy the link yourself.

4. Connect your browser. The connector shows a link and a short code, like this:

   ```
   open     https://mikolajpochec.github.io/sprawniej/#/connect/47615/…
   or type  K7F2-QXM9  where Sprawniej asks for a code
   ```

   Open the link and press **Connect**, or type the code on Sprawniej's sign-in screen. Either one works once, for ten
   minutes. If your browser asks whether Sprawniej can reach apps on this device, choose **Allow**.

That's it. The connector keeps running in the background, so you can close the terminal.

## Already signed in with a GitHub key?

Open Sprawniej, go to **Settings**, then **Profile**, and press **Switch to the GitHub CLI**. Follow the steps above,
and type the code in the box there. Your work stays as it is. Once you're switched, you can delete the key on
GitHub if you don't use it anywhere else.

## Everyday use

- **Another browser or computer.** Run `gh sprawniej` again for a new link and code. Press Enter in the terminal for
  another one.
- **Stop the connector.** Run `gh sprawniej stop`. Sprawniej can't save until it runs again.
- **Change the answers.** Run `gh sprawniej setup`.
- **Disconnect every browser.** Run `gh sprawniej forget`.

## When something doesn't work

- **"We couldn't reach the connector."** Run `gh sprawniej` in a terminal. Then check that your browser lets Sprawniej
  reach apps on this device (the icon next to the address).
- **"That code doesn't work."** It was used already or is older than ten minutes. Use the newest one the terminal
  shows, or press Enter there for a new one.
- **"The GitHub CLI is signed out."** Run `gh auth login`, then `gh sprawniej` again.
- **The GitHub CLI is signed in as another account** than the one you use in Sprawniej. Run `gh auth switch`, or sign
  out of Sprawniej first.

## Remove it

Run `gh sprawniej setup` and answer no to starting when you log in, run `gh sprawniej stop`, then:

```sh
gh extension remove sprawniej
```
